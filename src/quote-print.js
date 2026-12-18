'use strict';
// Add-on Penawaran — cetak surat A4: kop, isi template (isian diganti), tabel harga, penutup, tanda tangan bertingkat, catatan kaki.
// Format teks: **tebal**, baris baru = baris baru, Tab = rata kolom ("Perihal<Tab>: ..."),
// awali baris dengan ">> " = rata kanan, "^^ " = rata tengah. {{kode}} diganti isian.
const { esc, today } = require('./util');
const Q = require('./quotes');

const QUOTE_CSS = `
@page{size:A4;margin:0}*{box-sizing:border-box;margin:0;padding:0}html,body{background:#fff;color:#111}
body{font-family:"Times New Roman",Times,serif;font-size:12pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.toolbar{text-align:center;padding:6mm;font-family:"Segoe UI",Arial,sans-serif}.toolbar button,.toolbar a{font:inherit;font-size:11pt;padding:2.5mm 7mm;border:0;border-radius:2mm;background:#111;color:#fff;cursor:pointer;text-decoration:none;margin:0 1mm}
.toolbar a{background:#666}
.letter{width:210mm;min-height:297mm;padding:12mm 20mm 14mm;display:flex;flex-direction:column;position:relative}
.kop{display:flex;align-items:center;gap:5mm;padding-bottom:3mm;border-bottom:1.2mm double #111;margin-bottom:6mm}
.kop img.logo{width:22mm;height:22mm;object-fit:contain;flex:none}.kop .kt{flex:1;text-align:center;line-height:1.3}
.kop .kt .l1{font-size:16pt;font-weight:700;text-transform:uppercase;letter-spacing:.02em}.kop .kt .ln{font-size:10pt}
.kop.img{border:0;padding:0;display:block;margin:-4mm -8mm 6mm}.kop.img img{width:100%;display:block}
.body,.closing{line-height:1.5}.closing{margin-top:3mm}.ln{white-space:pre-wrap;tab-size:16ch;-moz-tab-size:16ch;min-height:1.5em}
.ln.r{text-align:right}.ln.c{text-align:center}
table.items{width:100%;border-collapse:collapse;margin:2mm 0 3mm;font-size:11pt}
table.items th,table.items td{border:.3mm solid #222;padding:1.4mm 2mm;vertical-align:top}
table.items th{background:#eee;font-weight:700;text-align:center}
table.items td.n{text-align:right;white-space:nowrap}table.items td.c{text-align:center}
table.items tfoot td{font-weight:700}
.signs{margin-top:8mm;break-inside:avoid}.sigrow{display:flex;justify-content:space-between;margin-bottom:6mm;break-inside:avoid}
.sigrow.one{justify-content:flex-end}.sigrow.mid{justify-content:center}
.sig{width:72mm;text-align:center;line-height:1.35}.sig .sp{height:22mm;display:flex;align-items:center;justify-content:center}
.sig .sp img{max-height:22mm;max-width:60mm}.sig .nm{font-weight:700;text-decoration:underline}
.qfoot{margin-top:auto;padding-top:3mm;border-top:.3mm solid #999;font-size:9pt;color:#333;text-align:center;line-height:1.4;font-family:"Segoe UI",Arial,sans-serif}
.void{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-20deg);font:800 54pt "Segoe UI",Arial,sans-serif;color:rgba(180,35,24,.22);border:2mm solid rgba(180,35,24,.22);padding:2mm 10mm;pointer-events:none;white-space:nowrap}
.sample{position:absolute;top:4mm;right:6mm;font:700 9pt "Segoe UI",Arial,sans-serif;color:#b42318}
@media screen{body{background:#e9e9e9}.letter{margin:0 auto 10mm;background:#fff;box-shadow:0 1mm 6mm rgba(0,0,0,.15)}}
@media print{.toolbar{display:none}}
`;

const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

// Ganti {{kode}} pada teks yang SUDAH di-escape; nilai di-escape di sini
function fill(escapedText, vals) {
  return escapedText.replace(Q.KEY_RE, (m, k) => (Object.prototype.hasOwnProperty.call(vals, k) ? esc(vals[k]) : m));
}

function itemsTable(ctx) {
  if (!ctx.items_enabled) return '';
  const rows = ctx.items.map((it, i) => `<tr><td class="c">${i + 1}</td><td>${esc(it.desc)}</td><td class="n">${esc(Q.fmtQty(it.qty))}</td>
<td class="c">${esc(it.unit || '')}</td><td class="n">${esc(Q.fmtMoney(it.price))}</td><td class="n">${esc(Q.fmtMoney(Math.round(it.qty * it.price)))}</td></tr>`).join('');
  const tax = Number(ctx.tax_percent) || 0;
  return `<table class="items"><thead><tr><th style="width:9mm">No</th><th>Uraian</th><th style="width:16mm">Jumlah</th><th style="width:16mm">Satuan</th><th style="width:30mm">Harga satuan</th><th style="width:32mm">Total</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6" class="c">—</td></tr>'}</tbody><tfoot>
${tax ? `<tr><td colspan="5" class="n">Subtotal</td><td class="n">${esc(Q.fmtMoney(ctx.subtotal))}</td></tr>
<tr><td colspan="5" class="n">Pajak ${esc(Q.fmtNum(tax, 2))}%</td><td class="n">${esc(Q.fmtMoney(ctx.tax))}</td></tr>` : ''}
<tr><td colspan="5" class="n">Total</td><td class="n">${esc(Q.fmtMoney(ctx.total))}</td></tr></tfoot></table>`;
}

// Teks bertanda -> baris HTML. {{tabel_item}} di baris sendiri = tabel.
function textBlock(text, vals, ctx, cls) {
  if (!text) return '';
  let tableDone = false;
  const lines = String(text).split('\n').map((raw) => {
    if (/^\s*\{\{\s*tabel_item\s*\}\}\s*$/.test(raw)) { tableDone = true; return itemsTable(ctx); }
    let align = '';
    let line = raw;
    if (line.startsWith('>> ')) { align = ' r'; line = line.slice(3); } else if (line.startsWith('^^ ')) { align = ' c'; line = line.slice(3); }
    return `<div class="ln${align}">${fill(rich(line), vals)}</div>`;
  }).join('');
  return { html: `<div class="${cls}">${lines}</div>`, tableDone };
}

function kopHtml(ctx, settings) {
  const mode = ctx.kop_mode;
  if (mode === 'tanpa') return '';
  if (mode === 'gambar') return ctx.kop_image ? `<header class="kop img"><img src="${esc(ctx.kop_image)}" alt=""></header>` : '';
  if (mode === 'teks') {
    const lines = String(ctx.kop_text || '').split('\n').filter((l) => l.trim());
    const logo = ctx.kop_logo ? `<img class="logo" src="${esc(ctx.kop_logo)}" alt="">` : '';
    return `<header class="kop">${logo}<div class="kt">${lines.map((l, i) => `<div class="${i ? 'ln' : 'l1'}">${rich(l)}</div>`).join('')}</div>${logo ? '<span style="width:22mm;flex:none"></span>' : ''}</header>`;
  }
  const logo = settings.logo_data_url ? `<img class="logo" src="${esc(settings.logo_data_url)}" alt="">` : '';
  return `<header class="kop">${logo}<div class="kt"><div class="l1">${esc(settings.office_name || '')}</div>
${settings.office_address ? `<div class="ln">${esc(settings.office_address)}</div>` : ''}</div>${logo ? '<span style="width:22mm;flex:none"></span>' : ''}</header>`;
}

function sigCell(s, images) {
  if (!s) return '<div class="sig"></div>';
  const img = images[s.id];
  return `<div class="sig" data-level="${esc(s.level)}">${s.label ? `<div>${rich(s.label)}</div>` : ''}
<div class="sp">${img ? `<img src="${esc(img)}" alt="">` : ''}</div>
<div class="nm">${esc(s.name)}</div>${s.title ? `<div>${esc(s.title)}</div>` : ''}</div>`;
}

function signsHtml(signers, images) {
  if (!signers.length) return '';
  return `<div class="signs">${Q.signerRows(signers).map((r) => {
    if (r.center) return `<div class="sigrow mid">${sigCell(r.center, images)}</div>`;
    if (!r.left) return `<div class="sigrow one">${sigCell(r.right, images)}</div>`;
    return `<div class="sigrow">${sigCell(r.left, images)}${sigCell(r.right, images)}</div>`;
  }).join('')}</div>`;
}

// ctx: { kop_mode, kop_text, kop_logo, kop_image, body, closing, footer, fields, items_enabled, tax_percent,
//        number, letter_date, values, items, signers, status }
function letterHtml(ctx, settings, { sample = false } = {}) {
  const t = Q.totals(ctx.items || [], ctx.tax_percent);
  const c = { ...ctx, ...t, items: ctx.items || [] };
  const vals = { nomor: c.number || '', tanggal: Q.fmtLongDate(c.letter_date), kantor: settings.office_name || '',
    subtotal: Q.fmtMoney(t.subtotal), pajak: Q.fmtMoney(t.tax), total: Q.fmtMoney(t.total), terbilang: Q.terbilang(t.total) };
  for (const f of c.fields || []) vals[f.key] = Q.displayField(f, (c.values || {})[f.key]);
  const body = textBlock(c.body, vals, c, 'body');
  const closing = textBlock(c.closing, vals, c, 'closing');
  // Tabel item tidak disebut di template -> taruh setelah isi
  const autoTable = c.items_enabled && !body.tableDone && !closing.tableDone ? itemsTable(c) : '';
  const images = {};
  for (const s of c.signers || []) if (s.sign_image) images[s.id] = s.sign_image;
  return `<main class="letter">${sample ? '<div class="sample">CONTOH</div>' : ''}${c.status === 'batal' ? '<div class="void">DIBATALKAN</div>' : ''}
${kopHtml(c, settings)}${body.html || ''}${autoTable}${closing.html || ''}${signsHtml(c.signers || [], images)}
${c.footer ? `<footer class="qfoot">${c.footer.split('\n').map((l) => fill(rich(l), vals)).join('<br>')}</footer>` : ''}</main>`;
}

function shell(title, inner, links) {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="stylesheet" href="/assets/quote.css"></head><body>
<div class="toolbar"><button type="button" data-print>Cetak / Simpan PDF</button>${links.map(([h, l]) => `<a href="${esc(h)}">${esc(l)}</a>`).join('')}</div>
${inner}<script src="/assets/app.js"></script></body></html>`;
}

// Gambar ttd diambil dari data penanda tangan saat ini (tidak disalin ke setiap surat agar database tetap kecil)
function withSignImages(signers) {
  return signers.map((s) => { const m = Q.getSigner(s.id); return { ...s, sign_image: m ? m.sign_image : null }; });
}

function quotePage(qt, settings, links) {
  const ctx = { ...qt.snap, kop_logo: qt.kop_logo, kop_image: qt.kop_image, number: qt.number, letter_date: qt.letter_date,
    values: qt.values, items: qt.items, signers: withSignImages(qt.signers), status: qt.status };
  return shell(`Penawaran ${qt.number}`, letterHtml(ctx, settings), links);
}

// Contoh dengan data rekaan, untuk melihat hasil format sebelum dipakai
function samplePage(tpl, settings, links) {
  const values = {};
  for (const f of tpl.fields) {
    values[f.key] = f.default || (f.type === 'tanggal' ? today()
      : f.type === 'uang' ? '1500000' : f.type === 'angka' ? '10' : f.type === 'paragraf' ? `(${f.label})\n(baris kedua)` : `(${f.label})`);
  }
  const signers = withSignImages(Q.listSigners().filter((s) => tpl.signers.includes(s.id))
    .map((s) => ({ id: s.id, name: s.name, title: s.title, label: s.label, level: s.level })));
  const ctx = { ...tpl, number: Q.nextNumberPreview(tpl), letter_date: today(), values,
    items: tpl.items_enabled ? [{ desc: 'Contoh barang A', qty: 2, unit: 'unit', price: 1250000 }, { desc: 'Contoh jasa pemasangan', qty: 1, unit: 'paket', price: 500000 }] : [],
    signers, status: 'terbit' };
  return shell(`Contoh: ${tpl.name}`, letterHtml(ctx, settings, { sample: true }), links);
}

module.exports = { QUOTE_CSS, letterHtml, quotePage, samplePage };
