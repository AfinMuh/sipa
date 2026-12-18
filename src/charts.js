'use strict';
// Grafik tanpa library: SVG/HTML dibuat di server (aman untuk CSP, ikut tercetak).
// Warna dari palet tervalidasi (skill dataviz): seri 1 biru, seri 2 oranye; status memakai warna status
// dan selalu disertai label. Tooltip: atribut data-tip (JS di ui.JS), aria-label untuk pembaca layar.
const { esc } = require('./util');

const fmtN = (n) => Number(n || 0).toLocaleString('id-ID');
const pct = (n, total) => (total ? Math.round((n / total) * 1000) / 10 : 0);
const fmtPct = (n, total) => `${pct(n, total).toLocaleString('id-ID')}%`;

// Sumbu y: 0..atas dengan langkah 1/2/5 x 10^k, minimal langkah 1 (data hitungan)
function ticks(max) {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw));
  const top = Math.ceil(max / step) * step;
  const out = [];
  for (let v = 0; v <= top + 1e-9; v += step) out.push(v);
  return out;
}

// Batang tegak (seri tunggal) dengan ujung atas membulat 4px dan jarak 2px antar batang
function columns(points, { width = 960, height = 240, unit = 'data', color = 'var(--s1)', title = '' } = {}) {
  if (!points.length || points.every((p) => !p.v)) return '<div class="chart-empty">Belum ada data pada periode ini.</div>';
  const padL = 40; const padR = 8; const padT = 18; const padB = 26;
  const W = width; const H = height;
  const pw = W - padL - padR; const ph = H - padT - padB;
  const tk = ticks(Math.max(...points.map((p) => p.v)));
  const top = tk[tk.length - 1];
  const y = (v) => padT + ph - (v / top) * ph;
  const band = pw / points.length;
  const bw = Math.max(2, Math.min(40, band - 2, band * 0.72));
  const every = Math.ceil(points.length / Math.max(1, Math.floor(pw / 64)));
  const peak = points.reduce((m, p, i) => (p.v > points[m].v ? i : m), 0);
  const out = [];
  out.push(`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" xmlns="http://www.w3.org/2000/svg">`);
  for (const t of tk) {
    const yy = y(t).toFixed(1);
    out.push(`<line class="grid" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/><text class="tick" x="${padL - 6}" y="${yy}" dy="4" text-anchor="end">${fmtN(t)}</text>`);
  }
  points.forEach((p, i) => {
    const cx = padL + band * i + band / 2;
    const x = cx - bw / 2;
    const yv = y(p.v);
    const h = padT + ph - yv;
    const tip = `${p.label}: ${fmtN(p.v)} ${unit}`;
    out.push(`<g class="col" data-tip="${esc(tip)}" role="img" aria-label="${esc(tip)}"><rect class="hit" x="${(padL + band * i).toFixed(1)}" y="${padT}" width="${band.toFixed(1)}" height="${ph}"/>`);
    if (p.v > 0) {
      const r = Math.min(4, bw / 2, h);
      out.push(`<path fill="${color}" d="M${x.toFixed(1)} ${(padT + ph).toFixed(1)}V${(yv + r).toFixed(1)}q0 -${r} ${r} -${r}h${(bw - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}V${(padT + ph).toFixed(1)}Z"/>`);
    }
    out.push('</g>');
    if (i % every === 0) out.push(`<text class="tick" x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(p.short || p.label)}</text>`);
    if (i === peak && p.v > 0) out.push(`<text class="val" x="${cx.toFixed(1)}" y="${(yv - 5).toFixed(1)}" text-anchor="middle">${fmtN(p.v)}</text>`);
  });
  out.push(`<line class="axis" x1="${padL}" x2="${W - padR}" y1="${padT + ph}" y2="${padT + ph}"/></svg>`);
  return out.join('');
}

// Batang mendatar (HTML): label · batang · angka (+ persen bila total diberikan)
function hbars(items, { total = null, color = 'var(--s1)', unit = 'data', empty = 'Belum ada data.' } = {}) {
  if (!items.length || items.every((x) => !x.v)) return `<div class="chart-empty">${esc(empty)}</div>`;
  const max = Math.max(1, ...items.map((x) => x.v));
  return `<div class="hbars">${items.map((x) => {
    const tip = `${x.label}: ${fmtN(x.v)} ${unit}${total ? ` (${fmtPct(x.v, total)})` : ''}`;
    return `<div class="hb" data-tip="${esc(tip)}"><span class="hb-l">${esc(x.label)}</span>
<span class="hb-t">${x.v ? `<span class="hb-b" style="width:${((x.v / max) * 100).toFixed(1)}%;background:${x.color || color}"></span>` : ''}</span>
<span class="hb-v">${fmtN(x.v)}${total ? `<small>${fmtPct(x.v, total)}</small>` : ''}</span></div>`;
  }).join('')}</div>`;
}

// Satu keseluruhan dibagi beberapa bagian + legenda (warna tidak pernah berdiri sendiri: ada label & angka)
function segbar(parts, { unit = 'data' } = {}) {
  const total = parts.reduce((s, p) => s + p.v, 0);
  if (!total) return '<div class="chart-empty">Belum ada data pada periode ini.</div>';
  const shown = parts.filter((p) => p.v > 0);
  return `<div class="seg" role="img" aria-label="${esc(shown.map((p) => `${p.label} ${p.v}`).join(', '))}">${shown.map((p) => {
    const tip = `${p.label}: ${fmtN(p.v)} ${unit} (${fmtPct(p.v, total)})`;
    return `<span data-tip="${esc(tip)}" style="flex-grow:${p.v};background:${p.color}"></span>`;
  }).join('')}</div>
<ul class="legend">${parts.map((p) => `<li><i style="background:${p.color}"></i>${esc(p.label)} <b>${fmtN(p.v)}</b> <span class="muted">${fmtPct(p.v, total)}</span></li>`).join('')}</ul>`;
}

// Tampilan tabel untuk setiap grafik (aksesibilitas & salin angka)
function tableView(head, rows, label = 'Lihat tabel') {
  if (!rows.length) return '';
  return `<details class="tview"><summary>${esc(label)}</summary><div class="tablewrap"><table><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>
${rows.map((r) => `<tr>${r.map((v, i) => `<td${i ? ' class="num"' : ''}>${esc(typeof v === 'number' ? fmtN(v) : v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}

const STATUS_COLOR = {
  tercatat: 'var(--st-good)', menunggu: 'var(--st-warn)', baru: 'var(--st-serious)', ditolak: 'var(--st-neutral)', batal: 'var(--st-critical)',
};

module.exports = { columns, hbars, segbar, tableView, ticks, fmtN, pct, fmtPct, STATUS_COLOR };
