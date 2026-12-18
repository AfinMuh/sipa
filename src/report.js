'use strict';
// Laporan: angka per periode untuk satu form (atau semua form) — dipakai halaman Laporan, Beranda, Rekap
const { q } = require('./db');
const F = require('./forms');
const { today, BULAN, pad } = require('./util');

const BLN = BULAN.map((b) => b.slice(0, 3));
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function addDays(day, n) {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000);
const fmtDay = (d) => `${Number(d.slice(8, 10))} ${BLN[Number(d.slice(5, 7)) - 1]}`;

const PRESETS = {
  '7': { label: '7 hari' }, '30': { label: '30 hari' }, bulan: { label: 'Bulan ini' },
  '90': { label: '3 bulan' }, tahun: { label: 'Tahun ini' },
};

// Periode dari query (?p=7|30|bulan|90|tahun atau ?dari=&sampai=)
function period(query, def = '30') {
  const t = today();
  const dari = query.get('dari'); const sampai = query.get('sampai');
  if (DATE.test(dari || '') && DATE.test(sampai || '') && dari <= sampai) {
    return { from: dari, to: sampai, preset: 'kustom', label: `${fmtDay(dari)} ${dari.slice(0, 4)} – ${fmtDay(sampai)} ${sampai.slice(0, 4)}` };
  }
  const p = PRESETS[query.get('p')] ? query.get('p') : def;
  let from;
  if (p === 'bulan') from = `${t.slice(0, 7)}-01`;
  else if (p === 'tahun') from = `${t.slice(0, 4)}-01-01`;
  else from = addDays(t, -(Number(p) - 1));
  return { from, to: t, preset: p, label: PRESETS[p].label };
}

// Deret waktu: per hari (<= 62 hari) atau per bulan, celah diisi 0
function series(formId, from, to) {
  const daily = daysBetween(from, to) <= 62;
  const key = daily ? 'substr(created_at, 1, 10)' : 'substr(created_at, 1, 7)';
  const rows = q(`SELECT ${key} AS k, COUNT(*) AS n FROM records WHERE (? IS NULL OR form_id = ?)
    AND created_at BETWEEN ? AND ? GROUP BY k`).all(formId, formId, `${from} 00:00:00`, `${to} 23:59:59`);
  const map = Object.fromEntries(rows.map((r) => [r.k, r.n]));
  const pts = [];
  if (daily) {
    for (let d = from; d <= to; d = addDays(d, 1)) pts.push({ key: d, label: `${fmtDay(d)} ${d.slice(0, 4)}`, short: fmtDay(d), v: map[d] || 0 });
  } else {
    let [y, m] = from.slice(0, 7).split('-').map(Number);
    const end = to.slice(0, 7);
    for (;;) {
      const k = `${y}-${pad(m)}`;
      if (k > end) break;
      pts.push({ key: k, label: `${BULAN[m - 1]} ${y}`, short: `${BLN[m - 1]} ${String(y).slice(2)}`, v: map[k] || 0 });
      if (++m > 12) { m = 1; y++; }
    }
  }
  return { daily, points: pts };
}

const range = (from, to) => [`${from} 00:00:00`, `${to} 23:59:59`];

function statusCounts(formId, from, to) {
  const out = { baru: 0, menunggu: 0, tercatat: 0, ditolak: 0, batal: 0 };
  for (const r of q(`SELECT status, COUNT(*) AS n FROM records WHERE (? IS NULL OR form_id = ?) AND created_at BETWEEN ? AND ?
      GROUP BY status`).all(formId, formId, ...range(from, to))) out[r.status] = r.n;
  return out;
}

// Rata-rata jam (null bila tidak ada data)
function avgHours(sql, ...a) {
  const r = q(sql).get(...a);
  return r && r.n ? { hours: r.h, n: r.n } : null;
}

function formReport(form, { from, to }) {
  const rg = range(from, to);
  const status = statusCounts(form.id, from, to);
  const total = Object.values(status).reduce((s, n) => s + n, 0);
  const source = Object.fromEntries(q(`SELECT source, COUNT(*) AS n FROM records WHERE form_id = ? AND created_at BETWEEN ? AND ?
    GROUP BY source`).all(form.id, ...rg).map((r) => [r.source, r.n]));
  // Petugas: input sendiri, proses isian publik, keputusan persetujuan
  const perUser = q(`SELECT u.name,
      SUM(CASE WHEN r.source = 'internal' AND r.created_by = u.id THEN 1 ELSE 0 END) AS input,
      SUM(CASE WHEN r.source = 'publik' AND r.processed_by = u.id THEN 1 ELSE 0 END) AS proses,
      SUM(CASE WHEN r.approval_by = u.id THEN 1 ELSE 0 END) AS putus
    FROM users u JOIN records r ON r.form_id = ? AND r.created_at BETWEEN ? AND ?
      AND u.id IN (r.created_by, r.processed_by, r.approval_by)
    GROUP BY u.id ORDER BY input + proses + putus DESC, u.name`).all(form.id, ...rg);
  const approvals = q(`SELECT u.name, a.name AS atas_nama,
      SUM(CASE WHEN r.status IN ('tercatat','batal') THEN 1 ELSE 0 END) AS setuju,
      SUM(CASE WHEN r.status = 'ditolak' THEN 1 ELSE 0 END) AS tolak
    FROM records r JOIN users u ON u.id = r.approval_by LEFT JOIN users a ON a.id = r.approval_for
    WHERE r.form_id = ? AND r.created_at BETWEEN ? AND ? GROUP BY r.approval_by, r.approval_for
    ORDER BY setuju + tolak DESC`).all(form.id, ...rg);
  const procTime = avgHours(`SELECT AVG((julianday(processed_at) - julianday(created_at)) * 24) AS h, COUNT(*) AS n
    FROM records WHERE form_id = ? AND source = 'publik' AND processed_at IS NOT NULL AND created_at BETWEEN ? AND ?`, form.id, ...rg);
  const apprTime = avgHours(`SELECT AVG((julianday(approval_at) - julianday(COALESCE(processed_at, created_at))) * 24) AS h, COUNT(*) AS n
    FROM records WHERE form_id = ? AND approval_at IS NOT NULL AND created_at BETWEEN ? AND ?`, form.id, ...rg);
  return {
    status, total, source, perUser, approvals, procTime, apprTime,
    series: series(form.id, from, to),
    questions: questionSummary(form, from, to),
  };
}

// Sebaran jawaban pertanyaan pilihan & skala (data yang tidak ditolak/batal)
function questionSummary(form, from, to) {
  const answers = q(`SELECT answers_json FROM records WHERE form_id = ? AND status IN ('baru','menunggu','tercatat')
    AND created_at BETWEEN ? AND ?`).all(form.id, ...range(from, to)).map((r) => JSON.parse(r.answers_json));
  return form.fields.filter((f) => ['radio', 'dropdown', 'checkbox', 'scale'].includes(f.type)).map((f) => {
    const keys = f.type === 'scale'
      ? Array.from({ length: f.options.max - f.options.min + 1 }, (_, i) => String(f.options.min + i))
      : f.options;
    const tally = Object.fromEntries(keys.map((k) => [k, 0]));
    let answered = 0;
    for (const a of answers) {
      const v = a[f.field_key];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
      answered++;
      for (const x of Array.isArray(v) ? v : [v]) if (String(x) in tally) tally[String(x)]++;
    }
    let average = null;
    if (f.type === 'scale' && answered) {
      average = Math.round(Object.entries(tally).reduce((s, [k, n]) => s + Number(k) * n, 0) / answered * 100) / 100;
    }
    return { label: f.label, type: f.type, answered, tally, average, options: f.options };
  });
}

// Semua form: deret + jumlah per form (Beranda & Rekap)
function overview({ from, to }) {
  const rg = range(from, to);
  const perForm = q(`SELECT f.id, f.title, COUNT(r.id) AS n,
      SUM(CASE WHEN r.status = 'tercatat' THEN 1 ELSE 0 END) AS tercatat
    FROM forms f JOIN records r ON r.form_id = f.id AND r.created_at BETWEEN ? AND ?
    GROUP BY f.id ORDER BY n DESC, f.title`).all(...rg);
  return { series: series(null, from, to), perForm, status: statusCounts(null, from, to) };
}

function fmtHours(x) {
  if (!x) return '—';
  const h = x.hours;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} menit`;
  if (h < 48) return `${(Math.round(h * 10) / 10).toLocaleString('id-ID')} jam`;
  return `${(Math.round((h / 24) * 10) / 10).toLocaleString('id-ID')} hari`;
}

module.exports = { period, PRESETS, series, formReport, overview, questionSummary, statusCounts, fmtHours, addDays, fmtDay, F };
