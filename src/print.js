'use strict';
// Halaman cetak: poster QR A4 & bukti pencatatan (QR dibuat offline)
const QRCode = require('qrcode');
const { esc, fmtDate } = require('./util');
const { displayValue, STATUS_LABEL } = require('./forms');
const T = require('./printtext');

function wifiPayload({ ssid, password, security = 'WPA', hidden = false }) {
  const e = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
  const sec = ['WPA', 'WEP', 'nopass'].includes(security) ? security : 'WPA';
  let out = `WIFI:T:${sec};S:${e(ssid)};`;
  if (sec !== 'nopass') out += `P:${e(password)};`;
  if (hidden) out += 'H:true;';
  return out + ';';
}

const qrSvg = (text) => QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });

const breakUrl = (u) => esc(u).replace(/([/-])(?=[^/])/g, '$1<wbr>');

const PRINT_CSS = `
@page{size:A4;margin:0}*{box-sizing:border-box;margin:0;padding:0}html,body{background:#fff;color:#111}
body{font-family:"Segoe UI","Helvetica Neue",Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;height:297mm;padding:16mm 16mm 14mm;display:flex;flex-direction:column;overflow:hidden}
header.kop{display:flex;align-items:center;gap:5mm;padding-bottom:4mm;border-bottom:.8mm solid #111}
.logo{width:18mm;height:18mm;object-fit:contain}.office{font-size:13pt;font-weight:700;letter-spacing:.02em;text-transform:uppercase}
.addr{font-size:9.5pt;color:#444;margin-top:1mm}
.title{text-align:center;margin:10mm 0 3mm}.title h1{font-size:30pt;line-height:1.12;font-weight:800}
.title p{font-size:12pt;color:#333;margin:4mm auto 0;max-width:150mm;line-height:1.45}
.cards{display:flex;gap:8mm;justify-content:center;margin-top:9mm}
.card{position:relative;flex:1;max-width:86mm;border:.5mm solid #111;border-radius:4mm;padding:9mm 7mm 6mm;text-align:center}
.card.solo{max-width:110mm}
.num{position:absolute;top:-5.5mm;left:50%;transform:translateX(-50%);width:11mm;height:11mm;border-radius:50%;background:#111;color:#fff;font-weight:800;font-size:15pt;display:flex;align-items:center;justify-content:center}
.card h2{font-size:15pt;margin-bottom:5mm}.qr{width:58mm;height:58mm;margin:0 auto}.card.solo .qr{width:82mm;height:82mm}
.qr svg{width:100%;height:100%;display:block;shape-rendering:crispEdges}
dl{margin-top:5mm}dt{font-size:8.5pt;color:#555;text-transform:uppercase;letter-spacing:.06em;margin-top:2.5mm}
dd{font-size:12.5pt;font-weight:700;margin-top:.8mm;word-break:break-word}dd.url{font-family:Consolas,"Courier New",monospace;font-size:11pt}
.steps{margin:10mm auto 0;width:100%;max-width:165mm}.steps h3{font-size:11pt;text-transform:uppercase;letter-spacing:.08em;margin-bottom:3mm}
.steps ol{list-style:none;counter-reset:s}.steps li{counter-increment:s;display:flex;gap:4mm;font-size:12pt;line-height:1.45;padding:2mm 0;border-top:.25mm solid #ccc}
.steps li::before{content:counter(s) ".";font-weight:800;min-width:6mm}
footer{margin-top:auto;padding-top:4mm;border-top:.25mm solid #ccc;font-size:9pt;color:#444;line-height:1.5;text-align:center}footer b{color:#111}
.toolbar{text-align:center;padding:6mm}.toolbar button,.toolbar a{font:inherit;font-size:11pt;padding:2.5mm 7mm;border:0;border-radius:2mm;background:#111;color:#fff;cursor:pointer;text-decoration:none;margin:0 1mm}
.toolbar a{background:#666}
@media screen{body{background:#e9e9e9}.page{margin:0 auto 10mm;background:#fff;box-shadow:0 1mm 6mm rgba(0,0,0,.15)}}
@media print{.toolbar{display:none}}
.slip{width:210mm;min-height:148mm;padding:14mm 16mm}.slip h1{font-size:18pt;margin:6mm 0 1mm}.slip .no{font-family:Consolas,monospace;font-size:15pt;font-weight:700}
.slip table{width:100%;border-collapse:collapse;margin-top:5mm;font-size:11pt}.slip td{padding:2mm 0;border-bottom:.25mm solid #ccc;vertical-align:top}
.slip td:first-child{width:62mm;color:#444}.slip .sign{display:flex;justify-content:flex-end;margin-top:12mm;font-size:11pt;text-align:center}
.slip .sign div{width:60mm}.slip .sign .space{height:20mm}.void{color:#b42318;font-weight:800;font-size:14pt;border:.6mm solid #b42318;display:inline-block;padding:1mm 4mm;margin-top:3mm}
`;

function kop(settings) {
  const logo = settings.logo_data_url ? `<img class="logo" src="${esc(settings.logo_data_url)}" alt="">` : '';
  return `<header class="kop">${logo}<div><div class="office">${esc(settings.office_name || '')}</div>
${settings.office_address ? `<div class="addr">${esc(settings.office_address)}</div>` : ''}</div></header>`;
}

function shell(title, inner, backHref, editHref) {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="stylesheet" href="/assets/print.css"></head><body>
<div class="toolbar"><button type="button" data-print>Cetak / Simpan PDF</button>${editHref ? `<a href="${esc(editHref)}">Ubah teks cetak</a>` : ''}${backHref ? `<a href="${esc(backHref)}">Kembali</a>` : ''}</div>
${inner}<script src="/assets/app.js"></script></body></html>`;
}

async function posterA4(form, settings, publicBase, backHref, editHref) {
  const formUrl = `${publicBase}/f/${form.slug}`;
  const hasWifi = !!settings.wifi_ssid;
  const sec = settings.wifi_security || 'WPA';
  const formQr = await qrSvg(formUrl);
  const wifiQr = hasWifi ? await qrSvg(wifiPayload({ ssid: settings.wifi_ssid, password: settings.wifi_password || '', security: sec })) : '';
  const t = T.resolve(form);
  const steps = T.lines(hasWifi ? t.poster_steps_wifi : t.poster_steps_nowifi).map(T.rich);
  const h2 = (v) => (v ? `<h2>${T.rich(v)}</h2>` : '');
  const wifiCard = hasWifi ? `<section class="card"><div class="num">1</div>${h2(t.poster_wifi_heading)}<div class="qr">${wifiQr}</div>
<dl><dt>Nama WiFi</dt><dd>${esc(settings.wifi_ssid)}</dd>${sec !== 'nopass' ? `<dt>Kata sandi</dt><dd>${esc(settings.wifi_password)}</dd>` : ''}</dl></section>` : '';
  const formCard = `<section class="card ${hasWifi ? '' : 'solo'}">${hasWifi ? '<div class="num">2</div>' : ''}${h2(t.poster_form_heading)}
<div class="qr">${formQr}</div><dl>${t.poster_url_label ? `<dt>${T.rich(t.poster_url_label)}</dt>` : ''}<dd class="url">${breakUrl(formUrl)}</dd></dl></section>`;
  return shell(`${form.title} — QR`, `<main class="page">${kop(settings)}
<div class="title">${t.poster_title ? `<h1>${T.rich(t.poster_title)}</h1>` : ''}${t.poster_subtitle ? `<p>${T.richBr(t.poster_subtitle)}</p>` : ''}</div>
<div class="cards">${wifiCard}${formCard}</div>
${steps.length || t.poster_steps_heading ? `<div class="steps">${t.poster_steps_heading ? `<h3>${T.rich(t.poster_steps_heading)}</h3>` : ''}<ol>${steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol></div>` : ''}
${t.poster_footer ? `<footer>${T.richBr(t.poster_footer)}</footer>` : ''}</main>`, backHref, editHref);
}

function slip(record, form, settings, backHref, editHref) {
  const t = T.resolve(form);
  const rows = form.fields.filter((f) => f.type !== 'section')
    .map((f) => `<tr><td>${esc(f.label)}</td><td>${esc(displayValue(record.answers[f.field_key]))}</td></tr>`).join('');
  const petugas = t.slip_sign_name || record.processed_by_name || record.created_by_name || '';
  const para = (v, style) => (v ? `<div style="${style}">${T.richBr(v)}</div>` : '');
  return shell(`Bukti ${record.record_number || record.reg_code}`, `<main class="page slip" style="height:auto">${kop(settings)}
${t.slip_title ? `<h1>${T.rich(t.slip_title)}</h1>` : ''}
<div class="no">${esc(record.record_number || record.reg_code || '')}</div>
<div style="font-size:11pt;color:#444;margin-top:1mm">Tanggal: ${esc(fmtDate(record.processed_at || record.created_at))}
${record.reg_code ? ` · Kode pendaftaran: ${esc(record.reg_code)}` : ''}</div>
${record.status === 'batal' ? `<div class="void">DIBATALKAN — ${esc(record.void_reason || '')}</div>` : ''}
${record.status !== 'tercatat' && record.status !== 'batal' ? `<div class="void">STATUS: ${esc(STATUS_LABEL[record.status])}</div>` : ''}
${para(t.slip_intro, 'font-size:11pt;margin-top:5mm;line-height:1.5')}
<table>${rows}</table>
${para(t.slip_note, 'font-size:11pt;margin-top:5mm;line-height:1.5')}
${t.slip_sign_label != null ? `<div class="sign"><div>${t.slip_sign_label ? T.rich(t.slip_sign_label) : ''}<div class="space"></div><b>${t.slip_sign_name === null ? '' : esc(petugas)}</b></div></div>` : ''}
${para(t.slip_footer, 'font-size:9pt;color:#444;margin-top:10mm;padding-top:3mm;border-top:.25mm solid #ccc;line-height:1.5;text-align:center')}</main>`, backHref, editHref);
}

module.exports = { posterA4, slip, qrSvg, wifiPayload, PRINT_CSS };
