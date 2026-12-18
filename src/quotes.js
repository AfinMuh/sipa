'use strict';
// Add-on Penawaran — domain: penanda tangan, format surat, penerbitan nomor, isi surat penawaran.
// Surat yang terbit menyimpan salinan teks format (snapshot): format boleh diubah tanpa mengubah surat lama.
// Tidak ada hapus surat: surat salah = dibatalkan dengan alasan, nomor tetap terpakai.
const db = require('./db');
const { FormError, formatNumber } = require('./forms');
const { now, today, pad, BULAN, intOrNull } = require('./util');

const q = db.q;

// Isian bawaan yang selalu tersedia di isi surat
const BUILTIN = {
  nomor: 'Nomor surat (otomatis)',
  tanggal: 'Tanggal surat, mis. 18 Desember 2026',
  tabel_item: 'Tabel barang/jasa beserta harga (tulis di baris sendiri)',
  subtotal: 'Jumlah sebelum pajak',
  pajak: 'Nilai pajak',
  total: 'Total harga',
  terbilang: 'Total dalam huruf, mis. "satu juta rupiah"',
  kantor: 'Nama kantor (Pengaturan)',
};
const FIELD_TYPES = { teks: 'Teks singkat', paragraf: 'Paragraf', tanggal: 'Tanggal', angka: 'Angka', uang: 'Uang (Rp)' };
const KOP_MODES = { kantor: 'Kop kantor (dari Pengaturan)', teks: 'Logo + teks sendiri', gambar: 'Gambar kop penuh', tanpa: 'Tanpa kop' };
const MAX_TEXT = 20000;
const MAX_IMG = 1250 * 1024; // data URL kop/ttd
const KEY_RE = /\{\{\s*([a-z0-9_]+)\s*\}\}/g;

const parseJson = (s, def) => { try { const v = JSON.parse(s || ''); return v == null ? def : v; } catch { return def; } };
const str = (v, max = 200) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);
const isImg = (s) => /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s);

function image(v, label) {
  const s = String(v || '');
  if (!s) return null;
  if (!isImg(s)) throw new FormError(`Format ${label} tidak valid. Pakai file PNG atau JPG.`);
  if (s.length > MAX_IMG) throw new FormError(`${label} terlalu besar (maks. sekitar 1 MB). Kecilkan ukuran gambarnya dulu.`);
  return s;
}

// ---------------------------------------------------------------- angka & uang
function fmtNum(n, dec = 0) {
  const v = Number(n) || 0;
  const neg = v < 0;
  const [i, d] = Math.abs(v).toFixed(dec).split('.');
  const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const out = d && Number(d) ? `${g},${d.replace(/0+$/, '')}` : g;
  return neg ? `-${out}` : out;
}
const fmtMoney = (n) => `Rp ${fmtNum(Math.round(Number(n) || 0))}`;
const fmtQty = (n) => fmtNum(n, 3);

function num(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
function terbilangInt(n) {
  n = Math.floor(n);
  if (n < 12) return SATUAN[n];
  if (n < 20) return `${terbilangInt(n - 10)} belas`;
  if (n < 100) return `${terbilangInt(n / 10)} puluh ${terbilangInt(n % 10)}`;
  if (n < 200) return `seratus ${terbilangInt(n - 100)}`;
  if (n < 1000) return `${terbilangInt(n / 100)} ratus ${terbilangInt(n % 100)}`;
  if (n < 2000) return `seribu ${terbilangInt(n - 1000)}`;
  if (n < 1e6) return `${terbilangInt(n / 1000)} ribu ${terbilangInt(n % 1000)}`;
  if (n < 1e9) return `${terbilangInt(n / 1e6)} juta ${terbilangInt(n % 1e6)}`;
  if (n < 1e12) return `${terbilangInt(n / 1e9)} miliar ${terbilangInt(n % 1e9)}`;
  return `${terbilangInt(n / 1e12)} triliun ${terbilangInt(n % 1e12)}`;
}
function terbilang(n) {
  const v = Math.round(Number(n) || 0);
  if (v === 0) return 'nol rupiah';
  return `${v < 0 ? 'minus ' : ''}${terbilangInt(Math.abs(v)).replace(/\s+/g, ' ').trim()} rupiah`;
}

function fmtLongDate(d) {
  const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[3])} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : String(d || '');
}

// ---------------------------------------------------------------- penanda tangan
function listSigners({ all = false } = {}) {
  return q(`SELECT s.*, u.name AS user_name FROM quote_signers s LEFT JOIN users u ON u.id = s.user_id
    ${all ? '' : 'WHERE s.active = 1'} ORDER BY s.active DESC, s.level, s.name`).all();
}
const getSigner = (id) => q('SELECT * FROM quote_signers WHERE id = ?').get(Number(id));

function saveSigner(id, input, user, ip) {
  const v = {
    name: str(input.name, 120), title: str(input.title, 120), label: str(input.label, 80),
    level: intOrNull(input.level), user_id: intOrNull(input.user_id) || null,
    active: input.active === undefined ? 1 : (input.active ? 1 : 0),
  };
  if (!v.name) throw new FormError('Nama penanda tangan wajib diisi.');
  if (v.level == null || v.level < 1 || v.level > 99) throw new FormError('Level harus angka 1–99 (1 = paling rendah).');
  if (v.user_id && !q('SELECT 1 FROM users WHERE id = ?').get(v.user_id)) throw new FormError('Akun yang dipilih tidak ditemukan.');
  let img;
  if (input.sign_image_clear) img = null;
  else if (input.sign_image) img = image(input.sign_image, 'Gambar tanda tangan');
  return db.tx(() => {
    const t = now();
    if (id) {
      const old = getSigner(id);
      if (!old) throw new FormError('Penanda tangan tidak ditemukan.');
      q(`UPDATE quote_signers SET name = ?, title = ?, label = ?, level = ?, user_id = ?, active = ?, sign_image = ?, updated_at = ? WHERE id = ?`)
        .run(v.name, v.title, v.label, v.level, v.user_id, v.active, img === undefined ? old.sign_image : img, t, old.id);
      db.audit(user.id, 'quote.signer.update', 'quote_signer', old.id, { name: v.name, level: v.level, active: v.active }, ip);
      return old.id;
    }
    const nid = q(`INSERT INTO quote_signers (name, title, label, level, user_id, active, sign_image, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`).run(v.name, v.title, v.label, v.level, v.user_id, img || null, t, t).id;
    db.audit(user.id, 'quote.signer.create', 'quote_signer', nid, { name: v.name, level: v.level }, ip);
    return nid;
  });
}

// Urutan tanda tangan: level terendah di kanan atas, berikutnya kiri atas, lalu kanan bawah, kiri bawah, dst.
// Jumlah ganjil (>1): yang paling tinggi sendirian di tengah bawah. Satu orang: kanan.
function signerRows(list) {
  const s = list.map((x, i) => ({ ...x, _i: i })).sort((a, b) => (a.level - b.level) || (a._i - b._i));
  const rows = [];
  if (s.length === 1) return [{ right: s[0] }];
  for (let i = 0; i < s.length; i += 2) {
    if (i + 1 < s.length) rows.push({ right: s[i], left: s[i + 1] });
    else rows.push({ center: s[i] });
  }
  return rows;
}

// ---------------------------------------------------------------- format surat
function getTemplate(id) {
  const t = q('SELECT * FROM quote_templates WHERE id = ?').get(Number(id));
  if (!t) return null;
  return { ...t, fields: parseJson(t.fields_json, []), signers: parseJson(t.signers_json, []) };
}
function listTemplates({ activeOnly = false } = {}) {
  return q(`SELECT t.id, t.name, t.is_active, t.number_code, t.number_format, t.kop_mode, t.items_enabled, t.updated_at,
    (SELECT COUNT(*) FROM quotes WHERE template_id = t.id) AS n_quotes,
    (SELECT COUNT(*) FROM quotes WHERE template_id = t.id AND status = 'terbit') AS n_terbit
    FROM quote_templates t ${activeOnly ? 'WHERE t.is_active = 1' : ''} ORDER BY t.is_active DESC, t.name`).all();
}

const keyOf = (label) => String(label || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

// input: objek biasa (routes yang mengubah body form jadi objek ini)
function normalizeTemplate(input) {
  const t = {
    name: str(input.name, 120),
    number_code: str(input.number_code, 20).toUpperCase(),
    number_format: str(input.number_format || '{NO}/{KODE}/{ROMAWI}/{THN}', 80),
    number_reset: ['tahunan', 'bulanan', 'tidak'].includes(input.number_reset) ? input.number_reset : 'tahunan',
    number_pad: Math.min(Math.max(intOrNull(input.number_pad) || 3, 1), 8),
    kop_mode: KOP_MODES[input.kop_mode] ? input.kop_mode : 'kantor',
    kop_text: str(input.kop_text, 1000),
    body: str(input.body, MAX_TEXT),
    closing: str(input.closing, MAX_TEXT),
    footer: str(input.footer, 2000),
    items_enabled: input.items_enabled ? 1 : 0,
    tax_percent: num(input.tax_percent) ?? 0,
  };
  if (!t.name) throw new FormError('Nama format wajib diisi, mis. "Penawaran Harga Barang".');
  if (!/^[A-Z0-9.-]{1,20}$/.test(t.number_code)) throw new FormError('Kode nomor hanya huruf, angka, titik, atau minus (mis. PNW).');
  if (!t.number_format.includes('{NO}')) throw new FormError('Format nomor harus memuat {NO}.');
  if (!t.body) throw new FormError('Isi template wajib diisi.');
  if (!Number.isFinite(t.tax_percent) || t.tax_percent < 0 || t.tax_percent > 100) throw new FormError('Pajak harus 0–100 (%).');
  if (t.kop_mode === 'teks' && !t.kop_text) throw new FormError('Isi teks kop, atau pilih jenis kop lain.');

  // Isian yang berganti tiap penawaran
  const fields = [];
  const seen = new Set();
  (input.fields || []).forEach((f) => {
    const label = str(f.label, 80);
    let key = keyOf(f.key || label);
    if (!label && !f.key) return;
    if (!key) throw new FormError(`Kode isian untuk "${label}" tidak valid. Pakai huruf kecil, angka, garis bawah.`);
    if (BUILTIN[key]) throw new FormError(`Kode isian "${key}" sudah dipakai isian bawaan. Pakai kode lain.`);
    if (seen.has(key)) throw new FormError(`Kode isian "${key}" dipakai dua kali.`);
    seen.add(key);
    fields.push({ key, label: label || key, type: FIELD_TYPES[f.type] ? f.type : 'teks', required: !!f.required, default: str(f.default, 2000) });
  });
  // {{kode}} di teks yang belum didefinisikan -> tambahkan otomatis sebagai teks singkat
  const text = [t.body, t.closing, t.footer, t.kop_text].join('\n');
  for (const m of text.matchAll(KEY_RE)) {
    const key = m[1];
    if (!BUILTIN[key] && !seen.has(key)) {
      seen.add(key);
      fields.push({ key, label: key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), type: 'teks', required: false, default: '' });
    }
  }
  t.fields = fields;
  t.signers = [...new Set((input.signers || []).map(Number).filter(Boolean))];
  return t;
}

function saveTemplate(id, input, user, ip) {
  const t = normalizeTemplate(input);
  const valid = new Set(q('SELECT id FROM quote_signers WHERE active = 1').all().map((r) => r.id));
  t.signers = t.signers.filter((x) => valid.has(x));
  const old = id ? getTemplate(id) : null;
  if (id && !old) throw new FormError('Format tidak ditemukan.');
  const logo = input.kop_logo_clear ? null : input.kop_logo ? image(input.kop_logo, 'Logo kop') : old ? old.kop_logo : null;
  const kimg = input.kop_image_clear ? null : input.kop_image ? image(input.kop_image, 'Gambar kop') : old ? old.kop_image : null;
  if (t.kop_mode === 'gambar' && !kimg) throw new FormError('Unggah gambar kop, atau pilih jenis kop lain.');
  return db.tx(() => {
    const ts = now();
    const vals = [t.name, t.number_code, t.number_format, t.number_reset, t.number_pad, t.kop_mode, logo, t.kop_text, kimg,
      t.body, t.closing, t.footer, JSON.stringify(t.fields), t.items_enabled, t.tax_percent, JSON.stringify(t.signers)];
    if (old) {
      q(`UPDATE quote_templates SET name = ?, number_code = ?, number_format = ?, number_reset = ?, number_pad = ?, kop_mode = ?,
        kop_logo = ?, kop_text = ?, kop_image = ?, body = ?, closing = ?, footer = ?, fields_json = ?, items_enabled = ?, tax_percent = ?,
        signers_json = ?, updated_at = ? WHERE id = ?`).run(...vals, ts, old.id);
      db.audit(user.id, 'quote.template.update', 'quote_template', old.id, { name: t.name, isian: t.fields.map((f) => f.key) }, ip);
      return old.id;
    }
    const nid = q(`INSERT INTO quote_templates (name, number_code, number_format, number_reset, number_pad, kop_mode, kop_logo, kop_text,
      kop_image, body, closing, footer, fields_json, items_enabled, tax_percent, signers_json, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...vals, user.id, ts, ts).id;
    db.audit(user.id, 'quote.template.create', 'quote_template', nid, { name: t.name }, ip);
    return nid;
  });
}

function setTemplateActive(id, on, user, ip) {
  const t = getTemplate(id);
  if (!t) throw new FormError('Format tidak ditemukan.');
  db.tx(() => {
    q('UPDATE quote_templates SET is_active = ?, updated_at = ? WHERE id = ?').run(on ? 1 : 0, now(), t.id);
    db.audit(user.id, on ? 'quote.template.activate' : 'quote.template.deactivate', 'quote_template', t.id, null, ip);
  });
}

// ---------------------------------------------------------------- penomoran
function numberScope(t, d) {
  if (t.number_reset === 'bulanan') return `quo:${t.id}:${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (t.number_reset === 'tidak') return `quo:${t.id}`;
  return `quo:${t.id}:${d.getFullYear()}`;
}
const dateOf = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
function nextNumberPreview(t, letterDate = today()) {
  const d = dateOf(letterDate);
  const r = q('SELECT value FROM counters WHERE scope = ?').get(numberScope(t, d));
  return formatNumber(t, (r ? r.value : 0) + 1, d);
}
function issueNumber(t, letterDate) {
  const d = dateOf(letterDate);
  const n = q(`INSERT INTO counters (scope, value) VALUES (?, 1)
    ON CONFLICT(scope) DO UPDATE SET value = value + 1 RETURNING value`).get(numberScope(t, d)).value;
  return formatNumber(t, n, d);
}

// ---------------------------------------------------------------- isi penawaran
// input: { letter_date, values: {key: str}, items: [{desc, qty, unit, price}], signers: [{id, level, label}] }
function normalizeQuote(tpl, input) {
  const errors = {};
  const letter_date = str(input.letter_date, 10) || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(letter_date) || Number.isNaN(dateOf(letter_date).getTime())) errors.letter_date = 'Tanggal surat tidak valid.';
  const values = {};
  for (const f of tpl.fields) {
    let v = str((input.values || {})[f.key], f.type === 'paragraf' ? 5000 : 500);
    if (f.type !== 'paragraf') v = v.replace(/\s*\n\s*/g, ' ');
    if (!v && f.required) { errors[f.key] = `${f.label} wajib diisi.`; continue; }
    if (v && f.type === 'tanggal' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[f.key] = `${f.label}: tanggal tidak valid.`;
    if (v && (f.type === 'angka' || f.type === 'uang') && Number.isNaN(num(v))) errors[f.key] = `${f.label} harus angka (tanpa titik pemisah ribuan).`;
    values[f.key] = v;
  }
  const items = [];
  if (tpl.items_enabled) {
    (input.items || []).forEach((it, i) => {
      const desc = str(it.desc, 500);
      const qty = num(it.qty);
      const price = num(it.price);
      if (!desc && qty == null && price == null) return;
      if (!desc) errors[`item_${i}`] = `Baris ${i + 1}: uraian wajib diisi.`;
      else if (qty == null || Number.isNaN(qty) || qty <= 0) errors[`item_${i}`] = `Baris ${i + 1}: jumlah harus angka lebih dari 0.`;
      else if (price == null || Number.isNaN(price) || price < 0) errors[`item_${i}`] = `Baris ${i + 1}: harga harus angka (0 atau lebih).`;
      items.push({ desc, qty: qty || 0, unit: str(it.unit, 30), price: price || 0 });
    });
  }
  const active = new Map(listSigners().map((s) => [s.id, s]));
  const signers = [];
  for (const s of input.signers || []) {
    const m = active.get(Number(s.id));
    if (!m) continue;
    const level = intOrNull(s.level) ?? m.level;
    if (level < 1 || level > 99) { errors.signers = 'Level tanda tangan harus 1–99.'; continue; }
    signers.push({ id: m.id, name: m.name, title: m.title || '', label: s.label != null ? str(s.label, 80) : (m.label || ''), level });
  }
  if (Object.keys(errors).length) {
    const e = new FormError(Object.values(errors)[0], errors);
    throw e;
  }
  return { letter_date, values, items, signers, ...totals(items, tpl.tax_percent) };
}

function totals(items, taxPercent) {
  const subtotal = items.reduce((s, it) => s + Math.round(it.qty * it.price), 0);
  const tax = Math.round(subtotal * (Number(taxPercent) || 0) / 100);
  return { subtotal, tax, total: subtotal + tax };
}

function snapshotOf(tpl) {
  return { name: tpl.name, kop_mode: tpl.kop_mode, kop_text: tpl.kop_text, body: tpl.body, closing: tpl.closing,
    footer: tpl.footer, fields: tpl.fields, items_enabled: tpl.items_enabled, tax_percent: tpl.tax_percent };
}

function createQuote(tplId, input, user, ip) {
  const tpl = getTemplate(tplId);
  if (!tpl || !tpl.is_active) throw new FormError('Format penawaran tidak ditemukan atau nonaktif.');
  const v = normalizeQuote(tpl, input);
  return db.tx(() => {
    const ts = now();
    const number = issueNumber(tpl, v.letter_date);
    const id = q(`INSERT INTO quotes (template_id, number, letter_date, values_json, items_json, signers_json, snapshot_json, total,
      status, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'terbit', ?, ?, ?, ?)`)
      .run(tpl.id, number, v.letter_date, JSON.stringify(v.values), JSON.stringify(v.items), JSON.stringify(v.signers),
        JSON.stringify(snapshotOf(tpl)), v.total, user.id, ts, user.id, ts).id;
    db.audit(user.id, 'quote.create', 'quote', id, { nomor: number, format: tpl.name, total: v.total }, ip);
    return { id, number };
  });
}

function getQuote(id) {
  const r = q(`SELECT qt.*, t.name AS template_name, t.kop_logo, t.kop_image, cu.name AS created_by_name, uu.name AS updated_by_name,
    vu.name AS voided_by_name FROM quotes qt JOIN quote_templates t ON t.id = qt.template_id
    LEFT JOIN users cu ON cu.id = qt.created_by LEFT JOIN users uu ON uu.id = qt.updated_by LEFT JOIN users vu ON vu.id = qt.voided_by
    WHERE qt.id = ?`).get(Number(id));
  if (!r) return null;
  const snap = parseJson(r.snapshot_json, {});
  const items = parseJson(r.items_json, []);
  return { ...r, snap, values: parseJson(r.values_json, {}), items, signers: parseJson(r.signers_json, []), ...totals(items, snap.tax_percent) };
}

function editQuote(id, input, user, ip) {
  const qt = getQuote(id);
  if (!qt) throw new FormError('Penawaran tidak ditemukan.');
  if (qt.status !== 'terbit') throw new FormError('Penawaran yang sudah dibatalkan tidak bisa diubah.');
  const v = normalizeQuote({ ...qt.snap, fields: qt.snap.fields || [] }, input);
  const changed = Object.keys(v.values).filter((k) => (qt.values[k] || '') !== v.values[k]);
  db.tx(() => {
    q(`UPDATE quotes SET letter_date = ?, values_json = ?, items_json = ?, signers_json = ?, total = ?, updated_by = ?, updated_at = ? WHERE id = ?`)
      .run(v.letter_date, JSON.stringify(v.values), JSON.stringify(v.items), JSON.stringify(v.signers), v.total, user.id, now(), qt.id);
    db.audit(user.id, 'quote.edit', 'quote', qt.id, { nomor: qt.number, isian: changed, total: v.total }, ip);
  });
}

function voidQuote(id, reason, user, ip) {
  const qt = getQuote(id);
  if (!qt) throw new FormError('Penawaran tidak ditemukan.');
  if (qt.status !== 'terbit') throw new FormError('Penawaran ini sudah dibatalkan.');
  const why = str(reason, 300);
  if (!why) throw new FormError('Tulis alasan pembatalan.');
  db.tx(() => {
    q("UPDATE quotes SET status = 'batal', void_reason = ?, voided_by = ?, voided_at = ?, updated_at = ? WHERE id = ? AND status = 'terbit'")
      .run(why, user.id, now(), now(), qt.id);
    db.audit(user.id, 'quote.void', 'quote', qt.id, { nomor: qt.number, alasan: why }, ip);
  });
}

function listQuotes({ template = null, status = '', search = '', limit = 300 } = {}) {
  const where = [];
  const args = [];
  if (template) { where.push('qt.template_id = ?'); args.push(Number(template)); }
  if (status === 'terbit' || status === 'batal') { where.push('qt.status = ?'); args.push(status); }
  if (search) { where.push('(qt.number LIKE ? OR qt.values_json LIKE ?)'); args.push(`%${search}%`, `%${search}%`); }
  return q(`SELECT qt.id, qt.number, qt.letter_date, qt.values_json, qt.snapshot_json, qt.total, qt.status, qt.created_at,
    t.name AS template_name, u.name AS created_by_name FROM quotes qt JOIN quote_templates t ON t.id = qt.template_id
    LEFT JOIN users u ON u.id = qt.created_by ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY qt.id DESC LIMIT ${Number(limit) || 300}`).all(...args)
    .map((r) => ({ ...r, values: parseJson(r.values_json, {}), fields: parseJson(r.snapshot_json, {}).fields || [] }));
}

// Nilai isian untuk dicetak di surat
function displayField(f, v) {
  if (v == null || v === '') return '';
  if (f.type === 'tanggal') return fmtLongDate(v);
  if (f.type === 'uang') return fmtMoney(v);
  if (f.type === 'angka') return fmtNum(Number(v), 3);
  return String(v);
}

module.exports = {
  BUILTIN, FIELD_TYPES, KOP_MODES, KEY_RE, fmtNum, fmtMoney, fmtQty, terbilang, fmtLongDate, displayField,
  listSigners, getSigner, saveSigner, signerRows,
  getTemplate, listTemplates, normalizeTemplate, saveTemplate, setTemplateActive, nextNumberPreview,
  normalizeQuote, totals, createQuote, getQuote, editQuote, voidQuote, listQuotes,
};
