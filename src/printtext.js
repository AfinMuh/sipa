'use strict';
// Teks cetak yang bisa diubah: poster QR A4 & bukti pencatatan.
// Urutan: isian per form (forms.print_json) -> bawaan kantor (settings.print_json) -> bawaan SIPA.
// Format sederhana: **tebal**, baris baru = baris baru. Isi "-" = sembunyikan bagian itu.
const db = require('./db');
const { esc } = require('./util');

const MAX_LEN = 2000;

// kind: line = 1 baris, text = paragraf, lines = daftar langkah (1 baris = 1 langkah)
// formOnly: hanya masuk akal per form (bawaannya diambil dari form itu sendiri)
const KEYS = [
  { key: 'poster_title', group: 'poster', kind: 'line', label: 'Judul besar', formOnly: true, def: (x) => x.form ? x.form.title : '(judul form)' },
  { key: 'poster_subtitle', group: 'poster', kind: 'text', label: 'Teks di bawah judul', formOnly: true, def: (x) => x.form ? x.form.description || '' : '(deskripsi form)' },
  { key: 'poster_wifi_heading', group: 'poster', kind: 'line', label: 'Judul kotak QR WiFi', def: () => 'Sambungkan WiFi' },
  { key: 'poster_form_heading', group: 'poster', kind: 'line', label: 'Judul kotak QR formulir', def: () => 'Buka Formulir' },
  { key: 'poster_url_label', group: 'poster', kind: 'line', label: 'Label alamat formulir', def: () => 'Atau ketik di browser' },
  { key: 'poster_steps_heading', group: 'poster', kind: 'line', label: 'Judul langkah', def: () => 'Cara mengisi' },
  { key: 'poster_steps_wifi', group: 'poster', kind: 'lines', label: 'Langkah (bila ada QR WiFi)', def: () => [
    'Scan **QR nomor 1** dengan kamera HP, lalu pilih **Sambungkan**.',
    'Scan **QR nomor 2** untuk membuka formulir.',
    'Isi formulir, kirim, lalu **tunjukkan kode pendaftaran** ke petugas.'].join('\n') },
  { key: 'poster_steps_nowifi', group: 'poster', kind: 'lines', label: 'Langkah (tanpa QR WiFi)', def: () => [
    'Pastikan HP tersambung ke **WiFi kantor**.',
    'Scan QR di atas dengan kamera HP untuk membuka formulir.',
    'Isi formulir, kirim, lalu **tunjukkan kode pendaftaran** ke petugas.'].join('\n') },
  { key: 'poster_footer', group: 'poster', kind: 'text', label: 'Catatan kaki', def: () =>
    'Formulir ini **hanya bisa dibuka dari jaringan WiFi kantor**, tidak lewat internet.\nJika formulir tidak terbuka, **matikan data seluler** lalu scan ulang.' },
  { key: 'slip_title', group: 'slip', kind: 'line', label: 'Judul bukti', formOnly: true, def: (x) => x.form ? x.form.title : '(judul form)' },
  { key: 'slip_intro', group: 'slip', kind: 'text', label: 'Teks pembuka (di atas tabel)', def: () => '' },
  { key: 'slip_note', group: 'slip', kind: 'text', label: 'Catatan (di bawah tabel)', def: () => '' },
  { key: 'slip_sign_label', group: 'slip', kind: 'line', label: 'Label tanda tangan', def: () => 'Petugas,' },
  { key: 'slip_sign_name', group: 'slip', kind: 'line', label: 'Nama penanda tangan', def: () => '(nama petugas yang mencatat)' },
  { key: 'slip_footer', group: 'slip', kind: 'text', label: 'Catatan kaki', def: () => '' },
];
const GROUPS = { poster: 'Poster QR A4 (form publik)', slip: 'Bukti pencatatan' };

function parse(json) {
  try { const o = JSON.parse(json || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
const globalTexts = () => parse(db.getSetting('print_json', '{}'));
const formTexts = (form) => parse(form && form.print_json);

// Nilai akhir per kunci. null = disembunyikan ("-"), '' = kosong (bagian tidak dicetak).
function resolve(form) {
  const g = globalTexts();
  const f = formTexts(form);
  const out = {};
  for (const k of KEYS) {
    let v = f[k.key];
    if (v == null || v === '') v = k.formOnly ? '' : g[k.key];
    if (v == null || v === '') v = k.key === 'slip_sign_name' ? '' : k.def({ form });
    out[k.key] = String(v).trim() === '-' ? null : String(v);
  }
  return out;
}

// Yang dipakai bila kolom per form dikosongkan (ditampilkan sebagai placeholder)
function inherited(k, form) {
  if (form && !k.formOnly) {
    const g = globalTexts()[k.key];
    if (g) return g;
  }
  return k.def({ form });
}

// esc() dulu, baru **tebal** -> <b>; aman dari HTML
function rich(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
}
const richBr = (s) => rich(s).replace(/\r?\n/g, '<br>');
const lines = (s) => String(s || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

function clean(body) {
  const out = {};
  for (const k of KEYS) {
    let v = String(body.get(k.key) || '').replace(/\r\n/g, '\n').trim();
    if (k.kind === 'line') v = v.replace(/\s*\n\s*/g, ' ');
    if (v.length > MAX_LEN) throw new Error(`Teks "${k.label}" terlalu panjang (maks. ${MAX_LEN} huruf).`);
    if (v) out[k.key] = v;
  }
  return out;
}

function saveForm(formId, body, userId, ip) {
  const data = clean(body);
  db.tx(() => {
    db.q('UPDATE forms SET print_json = ? WHERE id = ?').run(Object.keys(data).length ? JSON.stringify(data) : null, formId);
    db.audit(userId, 'form.print_text', 'form', formId, { keys: Object.keys(data) }, ip);
  });
}

function saveGlobal(body, userId, ip) {
  const data = clean(body);
  for (const k of KEYS) if (k.formOnly) delete data[k.key];
  db.tx(() => {
    db.setSettings({ print_json: JSON.stringify(data) });
    db.audit(userId, 'settings.print_text', 'settings', null, { keys: Object.keys(data) }, ip);
  });
}

// Formulir isian (dipakai halaman per form & halaman bawaan kantor)
function editorHtml({ form = null, values = {}, groups = ['poster', 'slip'] }) {
  return groups.map((g) => {
    const rows = KEYS.filter((k) => k.group === g && (form || !k.formOnly)).map((k) => {
      const ph = inherited(k, form);
      const val = values[k.key] || '';
      const input = k.kind === 'line'
        ? `<input type="text" id="${k.key}" name="${k.key}" maxlength="${MAX_LEN}" value="${esc(val)}" placeholder="${esc(ph)}">`
        : `<textarea id="${k.key}" name="${k.key}" maxlength="${MAX_LEN}" rows="${k.kind === 'lines' ? 4 : 3}" placeholder="${esc(ph)}">${esc(val)}</textarea>`;
      return `<div class="field"><label for="${k.key}">${esc(k.label)}</label>
${k.kind === 'lines' ? '<div class="help">Satu baris = satu langkah.</div>' : ''}${input}</div>`;
    }).join('');
    return `<div class="card"><h2>${esc(GROUPS[g])}</h2>${rows}</div>`;
  }).join('');
}

module.exports = { KEYS, GROUPS, resolve, rich, richBr, lines, formTexts, globalTexts, saveForm, saveGlobal, editorHtml };
