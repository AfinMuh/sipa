'use strict';
// Inti SIPA: form, penomoran resmi, pencatatan, form publik, kotak masuk, rekap
const { q, tx, audit } = require('./db');
const { now, pad, ROMAWI, intOrNull } = require('./util');

const FIELD_TYPES = {
  short_text: 'Teks singkat', paragraph: 'Paragraf', number: 'Angka', email: 'Email',
  phone: 'No. HP', date: 'Tanggal', time: 'Jam', radio: 'Pilihan tunggal',
  dropdown: 'Dropdown', checkbox: 'Pilihan ganda (multi)', scale: 'Skala', section: 'Judul bagian',
};
const CHOICE = ['radio', 'dropdown', 'checkbox'];
const STATUS_LABEL = { baru: 'Baru', menunggu: 'Menunggu persetujuan', tercatat: 'Tercatat', ditolak: 'Ditolak', batal: 'Batal' };
const DEFAULT_CONSENT =
  'Saya menyetujui data yang saya isi digunakan oleh kantor ini untuk keperluan pelayanan, ' +
  'dan tidak dibagikan ke pihak lain tanpa persetujuan saya.';
const RATE = { perDevice: 5, perIp: 10, minutes: 10 };
const MAX_LEN = { short_text: 200, paragraph: 2000 };

class FormError extends Error {
  constructor(message, details = null, code = 'VALIDATION') {
    super(message); this.code = code; this.details = details; this.status = 400;
  }
}

// ---------------------------------------------------------------------
// Penomoran
// ---------------------------------------------------------------------
function numberScope(form, d = new Date()) {
  if (form.number_reset === 'bulanan') return `rec:${form.id}:${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (form.number_reset === 'tidak') return `rec:${form.id}`;
  return `rec:${form.id}:${d.getFullYear()}`;
}

function formatNumber(form, n, d = new Date()) {
  return String(form.number_format || '{KODE}/{NO}/{ROMAWI}/{THN}')
    .replace(/\{KODE\}/g, form.number_code)
    .replace(/\{NO\}/g, String(n).padStart(form.number_pad || 4, '0'))
    .replace(/\{ROMAWI\}/g, ROMAWI[d.getMonth()])
    .replace(/\{BLN\}/g, pad(d.getMonth() + 1))
    .replace(/\{THN\}/g, String(d.getFullYear()))
    .replace(/\{TGL\}/g, pad(d.getDate()));
}

function bump(scope) {
  return q(`INSERT INTO counters (scope, value) VALUES (?, 1)
            ON CONFLICT(scope) DO UPDATE SET value = value + 1 RETURNING value`).get(scope).value;
}

function nextNumberPreview(form) {
  const r = q('SELECT value FROM counters WHERE scope = ?').get(numberScope(form));
  return formatNumber(form, (r ? r.value : 0) + 1);
}

function issueNumber(form) {
  return formatNumber(form, bump(numberScope(form)));
}

function issueRegCode(form) {
  const y = new Date().getFullYear();
  return `${form.reg_prefix}-${y}-${String(bump(`reg:${form.id}:${y}`)).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------
// Form: simpan & ambil
// ---------------------------------------------------------------------
function slugify(t) {
  return String(t).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'form';
}

function parseOptions(f) {
  if (!f.options_json) return null;
  try { return JSON.parse(f.options_json); } catch { return null; }
}

function getForm(idOrSlug, { includeArchived = false } = {}) {
  const form = /^\d+$/.test(String(idOrSlug))
    ? q('SELECT * FROM forms WHERE id = ?').get(Number(idOrSlug))
    : q('SELECT * FROM forms WHERE slug = ?').get(String(idOrSlug));
  if (!form) return null;
  const fields = q('SELECT * FROM form_fields WHERE form_id = ? ORDER BY position').all(form.id)
    .map((f) => ({ ...f, options: parseOptions(f) }));
  return { ...form, approvers: parseIds(form.approvers_json), distrib: form.distrib_json ? parseIds(form.distrib_json) : null, fields: includeArchived ? fields : fields.filter((f) => !f.archived) };
}

function parseIds(json) {
  try { const a = JSON.parse(json || '[]'); return Array.isArray(a) ? a.map(Number).filter(Number.isInteger) : []; } catch { return []; }
}

// ---------------------------------------------------------------------
// Distribusi: admin memakai semua form; operator hanya form yang dibagikan ke dia
// (distrib_json NULL = semua operator). Viewer tidak mengisi form.
// ---------------------------------------------------------------------
function canUse(user, form) {
  if (!user || !form) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'operator') return false;
  const d = form.distrib !== undefined ? form.distrib : (form.distrib_json ? parseIds(form.distrib_json) : null);
  return d == null || d.includes(user.id);
}
// null = tanpa batasan (admin/viewer); array = id form yang boleh dilihat operator
function allowedFormIds(user) {
  if (!user || user.role !== 'operator') return null;
  return q('SELECT id, distrib_json FROM forms').all().filter((f) => canUse(user, f)).map((f) => f.id);
}
function formsForUser(user) {
  return listForms().filter((f) => f.is_active && canUse(user, f));
}

function listForms() {
  return q(`SELECT f.*,
      (SELECT COUNT(*) FROM records r WHERE r.form_id = f.id AND r.status = 'tercatat') AS n_tercatat,
      (SELECT COUNT(*) FROM records r WHERE r.form_id = f.id AND r.status = 'baru') AS n_baru,
      (SELECT COUNT(*) FROM records r WHERE r.form_id = f.id AND r.status = 'menunggu') AS n_menunggu,
      (SELECT COUNT(*) FROM form_fields x WHERE x.form_id = f.id AND x.archived = 0 AND x.type != 'section') AS n_fields
    FROM forms f ORDER BY f.is_active DESC, f.title`).all();
}

// Normalisasi & validasi definisi dari form builder
function normalizeDef(input) {
  const errors = [];
  const d = {
    title: String(input.title || '').trim(),
    description: String(input.description || '').trim() || null,
    is_public: input.is_public ? 1 : 0,
    number_code: String(input.number_code || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 12),
    number_format: String(input.number_format || '{KODE}/{NO}/{ROMAWI}/{THN}').trim().slice(0, 80),
    number_reset: ['tahunan', 'bulanan', 'tidak'].includes(input.number_reset) ? input.number_reset : 'tahunan',
    number_pad: Math.min(Math.max(intOrNull(input.number_pad) || 4, 1), 8),
    reg_prefix: String(input.reg_prefix || 'REG').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'REG',
    success_message: String(input.success_message || '').trim() || 'Terima kasih. Tunjukkan kode pendaftaran ini ke petugas.',
    consent_text: String(input.consent_text || '').trim() || null,
    open_at: input.open_at || null,
    close_at: input.close_at || null,
    max_responses: intOrNull(input.max_responses),
    one_per_device: input.one_per_device ? 1 : 0,
    approval: input.approval ? 1 : 0,
    approvers: [...new Set((Array.isArray(input.approvers) ? input.approvers : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))],
    distrib: input.distrib_all === false
      ? [...new Set((Array.isArray(input.distrib) ? input.distrib : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : null,
    guide_text: String(input.guide_text || '').replace(/\r\n/g, '\n').trim().slice(0, 6000) || null,
    fields: Array.isArray(input.fields) ? input.fields : [],
  };
  if (!d.title) errors.push('Judul form wajib diisi.');
  if (d.title.length > 120) errors.push('Judul maksimal 120 karakter.');
  if (!d.number_code) errors.push('Kode penomoran wajib diisi (mis. SKU, LGL).');
  if (!d.number_format.includes('{NO}')) errors.push('Format nomor harus memuat {NO}.');
  if (d.is_public && !d.consent_text) d.consent_text = DEFAULT_CONSENT;
  if (d.max_responses != null && d.max_responses < 1) errors.push('Kuota minimal 1.');
  if (d.approval && !d.approvers.length) errors.push('Pilih minimal satu penyetuju untuk form yang butuh persetujuan.');
  if (!d.approval) d.approvers = [];
  if (d.distrib && !d.distrib.length) errors.push('Pilih minimal satu operator, atau bagikan ke semua operator.');
  if (d.open_at && d.close_at && d.open_at >= d.close_at) errors.push('Waktu tutup harus setelah waktu buka.');

  const inputs = d.fields.filter((f) => f && f.type !== 'section');
  if (!inputs.length) errors.push('Form minimal punya 1 pertanyaan.');
  if (d.fields.length > 80) errors.push('Maksimal 80 field per form.');

  d.fields = d.fields.map((f, i) => {
    const n = `Field #${i + 1}`;
    const out = {
      key: /^f\d+$/.test(String(f.key || '')) ? f.key : null,
      type: f.type,
      label: String(f.label || '').trim().slice(0, 200),
      help_text: String(f.help_text || '').trim().slice(0, 300) || null,
      placeholder: String(f.placeholder || '').trim().slice(0, 100) || null,
      required: f.type === 'section' ? 0 : (f.required ? 1 : 0),
      show_in_list: f.show_in_list ? 1 : 0,
      options: null, min_select: null, max_select: null,
    };
    if (!FIELD_TYPES[out.type]) errors.push(`${n}: tipe tidak dikenal.`);
    if (!out.label) errors.push(`${n}: label wajib diisi.`);
    if (CHOICE.includes(out.type)) {
      const opts = (Array.isArray(f.options) ? f.options : String(f.options || '').split('\n'))
        .map((o) => String(o).trim()).filter(Boolean);
      if (opts.length < 2) errors.push(`"${out.label || n}": pilihan minimal 2.`);
      if (new Set(opts).size !== opts.length) errors.push(`"${out.label || n}": ada pilihan yang sama.`);
      out.options = opts;
      if (out.type === 'checkbox') {
        out.min_select = intOrNull(f.min_select);
        out.max_select = intOrNull(f.max_select);
        if (out.min_select != null && out.max_select != null && out.min_select > out.max_select) {
          errors.push(`"${out.label}": minimal pilih lebih besar dari maksimal.`);
        }
      }
    }
    if (out.type === 'scale') {
      const o = f.options || {};
      const min = intOrNull(o.min) ?? 1;
      const max = intOrNull(o.max) ?? 5;
      if (min >= max || max - min > 10) errors.push(`"${out.label}": skala harus min < max, rentang maks 10.`);
      out.options = { min, max, min_label: String(o.min_label || '').slice(0, 30), max_label: String(o.max_label || '').slice(0, 30) };
    }
    if (out.type === 'number') {
      const o = f.options || {};
      const min = o.min === '' || o.min == null ? null : Number(o.min);
      const max = o.max === '' || o.max == null ? null : Number(o.max);
      out.options = { min: Number.isFinite(min) ? min : null, max: Number.isFinite(max) ? max : null };
    }
    return out;
  });
  if (errors.length) throw new FormError(errors[0], { list: errors });
  return d;
}

function saveForm(input, userId, formId = null, ip = null) {
  const d = normalizeDef(input);
  const ts = now();
  return tx(() => {
    // Penyetuju harus akun aktif
    d.approvers = d.approvers.filter((uid) => q('SELECT 1 FROM users WHERE id = ? AND active = 1').get(uid));
    if (d.approval && !d.approvers.length) throw new FormError('Penyetuju yang dipilih tidak aktif. Pilih akun lain.');
    const approversJson = d.approvers.length ? JSON.stringify(d.approvers) : null;
    if (d.distrib) d.distrib = d.distrib.filter((uid) => q("SELECT 1 FROM users WHERE id = ? AND active = 1 AND role = 'operator'").get(uid));
    if (d.distrib && !d.distrib.length) throw new FormError('Operator yang dipilih tidak aktif. Pilih akun lain.');
    const distribJson = d.distrib ? JSON.stringify(d.distrib) : null;
    let id = formId;
    if (!id) {
      let slug = slugify(d.title);
      for (let i = 2; q('SELECT 1 FROM forms WHERE slug = ?').get(slug); i++) slug = `${slugify(d.title)}-${i}`;
      id = q(`INSERT INTO forms (slug, title, description, is_public, number_code, number_format, number_reset,
              number_pad, reg_prefix, success_message, consent_text, open_at, close_at, max_responses,
              one_per_device, approval, approvers_json, distrib_json, guide_text, is_sample, created_by, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(slug, d.title, d.description, d.is_public, d.number_code, d.number_format, d.number_reset,
          d.number_pad, d.reg_prefix, d.success_message, d.consent_text, d.open_at, d.close_at,
          d.max_responses, d.one_per_device, d.approval, approversJson, distribJson, d.guide_text, input.is_sample ? 1 : 0, userId, ts, ts).id;
      audit(userId, 'form.create', 'form', id, { title: d.title, persetujuan: d.approval ? d.approvers : null, distribusi: d.distrib || 'semua operator' }, ip);
    } else {
      q(`UPDATE forms SET title = ?, description = ?, is_public = ?, number_code = ?, number_format = ?,
          number_reset = ?, number_pad = ?, reg_prefix = ?, success_message = ?, consent_text = ?, open_at = ?,
          close_at = ?, max_responses = ?, one_per_device = ?, approval = ?, approvers_json = ?, distrib_json = ?,
          guide_text = ?, updated_at = ? WHERE id = ?`)
        .run(d.title, d.description, d.is_public, d.number_code, d.number_format, d.number_reset, d.number_pad,
          d.reg_prefix, d.success_message, d.consent_text, d.open_at, d.close_at, d.max_responses,
          d.one_per_device, d.approval, approversJson, distribJson, d.guide_text, ts, id);
      audit(userId, 'form.update', 'form', id, { title: d.title, persetujuan: d.approval ? d.approvers : null, distribusi: d.distrib || 'semua operator' }, ip);
    }

    // Field: kunci lama dipertahankan; yang dihapus diarsipkan bila sudah ada data
    const existing = q('SELECT * FROM form_fields WHERE form_id = ?').all(id);
    const hasData = !!q('SELECT 1 FROM records WHERE form_id = ? LIMIT 1').get(id);
    let maxKey = existing.reduce((m, f) => Math.max(m, Number(f.field_key.slice(1)) || 0), 0);
    const kept = new Set();
    d.fields.forEach((f, i) => {
      const old = f.key && existing.find((e) => e.field_key === f.key);
      const opts = f.options != null ? JSON.stringify(f.options) : null;
      if (old) {
        kept.add(old.field_key);
        q(`UPDATE form_fields SET position = ?, type = ?, label = ?, help_text = ?, placeholder = ?, required = ?,
            options_json = ?, min_select = ?, max_select = ?, show_in_list = ?, archived = 0 WHERE id = ?`)
          .run(i + 1, f.type, f.label, f.help_text, f.placeholder, f.required, opts, f.min_select, f.max_select,
            f.show_in_list, old.id);
      } else {
        const key = `f${++maxKey}`;
        kept.add(key);
        q(`INSERT INTO form_fields (form_id, field_key, position, type, label, help_text, placeholder, required,
            options_json, min_select, max_select, show_in_list) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, key, i + 1, f.type, f.label, f.help_text, f.placeholder, f.required, opts, f.min_select,
            f.max_select, f.show_in_list);
      }
    });
    for (const e of existing) {
      if (kept.has(e.field_key)) continue;
      if (hasData) q('UPDATE form_fields SET archived = 1, position = 1000 + position WHERE id = ?').run(e.id);
      else q('DELETE FROM form_fields WHERE id = ?').run(e.id);
    }
    return getForm(id);
  });
}

function setFormActive(id, active, userId, ip) {
  q('UPDATE forms SET is_active = ?, updated_at = ? WHERE id = ?').run(active ? 1 : 0, now(), id);
  audit(userId, active ? 'form.activate' : 'form.deactivate', 'form', id, null, ip);
}

function availability(form, at = now()) {
  if (!form || !form.is_public) return { open: false, reason: 'Formulir tidak ditemukan.' };
  if (!form.is_active) return { open: false, reason: 'Formulir sedang ditutup.' };
  if (form.open_at && at < form.open_at) return { open: false, reason: `Formulir dibuka mulai ${form.open_at.slice(0, 16)}.` };
  if (form.close_at && at > form.close_at) return { open: false, reason: 'Pendaftaran sudah ditutup.' };
  if (form.max_responses != null) {
    const { n } = q("SELECT COUNT(*) AS n FROM records WHERE form_id = ? AND source = 'publik' AND status != 'ditolak'").get(form.id);
    if (n >= form.max_responses) return { open: false, reason: 'Kuota pendaftaran sudah penuh.' };
  }
  return { open: true };
}

// ---------------------------------------------------------------------
// Validasi jawaban
// ---------------------------------------------------------------------
function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Ambil jawaban dari body form HTML (nama input: a_f1, a_f2, ...)
function answersFromBody(form, body) {
  const raw = {};
  for (const f of form.fields) {
    if (f.type === 'section') continue;
    const name = `a_${f.field_key}`;
    raw[f.field_key] = f.type === 'checkbox' ? body.getAll(name) : body.get(name);
  }
  return raw;
}

function validateAnswers(form, raw) {
  const errors = {};
  const clean = {};
  for (const f of form.fields) {
    if (f.type === 'section') continue;
    let v = raw ? raw[f.field_key] : undefined;
    const opt = f.options || {};
    if (typeof v === 'string') v = v.trim();
    if (Array.isArray(v)) v = v.map((x) => String(x).trim()).filter(Boolean);
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
    if (empty) { if (f.required) errors[f.field_key] = 'Wajib diisi.'; continue; }
    const k = f.field_key;
    switch (f.type) {
      case 'short_text': case 'paragraph': {
        const s = String(v);
        if (s.length > MAX_LEN[f.type]) errors[k] = `Maksimal ${MAX_LEN[f.type]} karakter.`;
        else clean[k] = s;
        break;
      }
      case 'number': {
        const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
        if (!Number.isFinite(n)) errors[k] = 'Harus berupa angka.';
        else if (opt.min != null && n < opt.min) errors[k] = `Minimal ${opt.min}.`;
        else if (opt.max != null && n > opt.max) errors[k] = `Maksimal ${opt.max}.`;
        else clean[k] = n;
        break;
      }
      case 'email': {
        const s = String(v).toLowerCase();
        if (s.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) errors[k] = 'Format email tidak valid.';
        else clean[k] = s;
        break;
      }
      case 'phone': {
        let s = String(v).replace(/[\s\-().]/g, '');
        if (s.startsWith('+62')) s = '0' + s.slice(3);
        else if (s.startsWith('62')) s = '0' + s.slice(2);
        if (!/^0\d{8,13}$/.test(s)) errors[k] = 'Nomor HP tidak valid (contoh: 0812xxxxxxx).';
        else clean[k] = s;
        break;
      }
      case 'date':
        if (!isValidDate(String(v))) errors[k] = 'Tanggal tidak valid.'; else clean[k] = String(v);
        break;
      case 'time':
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) errors[k] = 'Jam tidak valid.'; else clean[k] = String(v);
        break;
      case 'radio': case 'dropdown':
        if (!Array.isArray(f.options) || !f.options.includes(v)) errors[k] = 'Pilihan tidak valid.'; else clean[k] = v;
        break;
      case 'checkbox': {
        const arr = Array.isArray(v) ? v : [v];
        const uniq = [...new Set(arr)];
        if (uniq.some((x) => !f.options.includes(x))) errors[k] = 'Ada pilihan tidak valid.';
        else if (f.min_select != null && uniq.length < f.min_select) errors[k] = `Pilih minimal ${f.min_select}.`;
        else if (f.max_select != null && uniq.length > f.max_select) errors[k] = `Pilih maksimal ${f.max_select}.`;
        else clean[k] = f.options.filter((o) => uniq.includes(o));
        break;
      }
      case 'scale': {
        const n = Number(v);
        if (!Number.isInteger(n) || n < opt.min || n > opt.max) errors[k] = `Pilih ${opt.min}–${opt.max}.`;
        else clean[k] = n;
        break;
      }
      default: errors[k] = 'Tipe tidak didukung.';
    }
  }
  return { errors, clean };
}

function assertValid(form, raw) {
  const { errors, clean } = validateAnswers(form, raw);
  if (Object.keys(errors).length) throw new FormError('Periksa kembali isian yang ditandai merah.', errors);
  return clean;
}

// ---------------------------------------------------------------------
// Pencatatan
// ---------------------------------------------------------------------
function minutesAgo(m) { return now(new Date(Date.now() - m * 60000)); }

function submitPublic(slug, raw, meta = {}) {
  const form = getForm(slug);
  const av = availability(form);
  if (!av.open) throw new FormError(av.reason, null, 'CLOSED');
  if (meta.honeypot) throw new FormError('Isian ditolak.', null, 'SPAM');
  if (form.consent_text && !meta.consent) {
    throw new FormError('Centang persetujuan penggunaan data terlebih dahulu.', { _consent: 'Wajib disetujui.' });
  }
  const clean = assertValid(form, raw);
  const deviceId = meta.device_id ? String(meta.device_id).slice(0, 64) : null;
  const ip = meta.ip ? String(meta.ip).slice(0, 45) : null;

  return tx(() => {
    const since = minutesAgo(RATE.minutes);
    if (deviceId && q("SELECT COUNT(*) AS n FROM records WHERE source = 'publik' AND device_id = ? AND created_at >= ?").get(deviceId, since).n >= RATE.perDevice) {
      throw new FormError('Terlalu banyak isian dari perangkat ini. Coba lagi beberapa menit lagi.', null, 'RATE_LIMIT');
    }
    if (ip && q("SELECT COUNT(*) AS n FROM records WHERE source = 'publik' AND ip_address = ? AND created_at >= ?").get(ip, since).n >= RATE.perIp) {
      throw new FormError('Terlalu banyak isian dari jaringan ini. Coba lagi beberapa menit lagi.', null, 'RATE_LIMIT');
    }
    if (form.one_per_device && deviceId) {
      const dup = q("SELECT reg_code FROM records WHERE form_id = ? AND device_id = ? AND status != 'ditolak'").get(form.id, deviceId);
      if (dup) throw new FormError(`Perangkat ini sudah mengisi formulir ini (kode ${dup.reg_code}).`, null, 'DUPLICATE');
    }
    const av2 = availability(form);
    if (!av2.open) throw new FormError(av2.reason, null, 'CLOSED');

    const ts = now();
    const reg = issueRegCode(form);
    const id = q(`INSERT INTO records (form_id, source, status, reg_code, answers_json, device_id, ip_address,
        user_agent, consent_at, created_at, updated_at) VALUES (?, 'publik', 'baru', ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(form.id, reg, JSON.stringify(clean), deviceId, ip, meta.user_agent ? String(meta.user_agent).slice(0, 300) : null,
        form.consent_text ? ts : null, ts, ts).id;
    audit(null, 'record.submit_public', 'record', id, { form_id: form.id, reg_code: reg }, ip);
    return { id, reg_code: reg, form };
  });
}

function createInternal(formId, raw, userId, ip) {
  const form = getForm(formId);
  if (!form) throw new FormError('Form tidak ditemukan.', null, 'NOT_FOUND');
  if (!form.is_active) throw new FormError('Form sedang nonaktif.', null, 'CLOSED');
  const clean = assertValid(form, raw);
  return tx(() => {
    const ts = now();
    if (form.approval) {
      // Butuh persetujuan: belum dapat nomor
      const id = q(`INSERT INTO records (form_id, source, status, answers_json, created_by, created_at, updated_at)
          VALUES (?, 'internal', 'menunggu', ?, ?, ?, ?)`).run(form.id, JSON.stringify(clean), userId, ts, ts).id;
      audit(userId, 'record.create', 'record', id, { status: 'menunggu' }, ip);
      return { id, record_number: null, pending: true };
    }
    const number = issueNumber(form);
    const id = q(`INSERT INTO records (form_id, source, status, record_number, answers_json, created_by,
        created_at, updated_at, processed_by, processed_at) VALUES (?, 'internal', 'tercatat', ?, ?, ?, ?, ?, ?, ?)`)
      .run(form.id, number, JSON.stringify(clean), userId, ts, ts, userId, ts).id;
    audit(userId, 'record.create', 'record', id, { record_number: number }, ip);
    return { id, record_number: number };
  });
}

function getRecord(id) {
  const r = q(`SELECT r.*, c.name AS created_by_name, p.name AS processed_by_name, v.name AS voided_by_name,
      ab.name AS approval_by_name, af.name AS approval_for_name
    FROM records r LEFT JOIN users c ON c.id = r.created_by LEFT JOIN users p ON p.id = r.processed_by
    LEFT JOIN users v ON v.id = r.voided_by LEFT JOIN users ab ON ab.id = r.approval_by
    LEFT JOIN users af ON af.id = r.approval_for WHERE r.id = ?`).get(Number(id));
  if (!r) return null;
  return { ...r, answers: JSON.parse(r.answers_json) };
}

function requireStatus(r, allowed) {
  if (!r) throw new FormError('Data tidak ditemukan.', null, 'NOT_FOUND');
  if (!allowed.includes(r.status)) throw new FormError(`Data berstatus "${STATUS_LABEL[r.status]}", aksi ini tidak bisa dilakukan.`, null, 'STATE');
}

function processRecord(id, userId, note, ip) {
  return tx(() => {
    const r = getRecord(id);
    requireStatus(r, ['baru']);
    const form = getForm(r.form_id);
    if (form.approval) {
      q(`UPDATE records SET status = 'menunggu', processed_by = ?, processed_at = ?, note = ?, updated_at = ? WHERE id = ?`)
        .run(userId, now(), note || null, now(), r.id);
      audit(userId, 'record.submit_approval', 'record', r.id, { reg_code: r.reg_code }, ip);
      return null;
    }
    const number = issueNumber(form);
    q(`UPDATE records SET status = 'tercatat', record_number = ?, processed_by = ?, processed_at = ?, note = ?,
        updated_at = ? WHERE id = ?`).run(number, userId, now(), note || null, now(), r.id);
    audit(userId, 'record.process', 'record', r.id, { record_number: number, reg_code: r.reg_code }, ip);
    return number;
  });
}

function rejectRecord(id, userId, reason, ip) {
  if (!String(reason || '').trim()) throw new FormError('Alasan penolakan wajib diisi.');
  return tx(() => {
    const r = getRecord(id);
    requireStatus(r, ['baru']);
    q(`UPDATE records SET status = 'ditolak', reject_reason = ?, processed_by = ?, processed_at = ?, updated_at = ?
        WHERE id = ?`).run(String(reason).trim(), userId, now(), now(), r.id);
    audit(userId, 'record.reject', 'record', r.id, { reason }, ip);
  });
}

// Batal = nomor tetap terpakai, data tetap ada (bukan hapus)
function voidRecord(id, userId, reason, ip) {
  if (!String(reason || '').trim()) throw new FormError('Alasan pembatalan wajib diisi.');
  return tx(() => {
    const r = getRecord(id);
    requireStatus(r, ['tercatat']);
    q(`UPDATE records SET status = 'batal', void_reason = ?, voided_by = ?, voided_at = ?, updated_at = ? WHERE id = ?`)
      .run(String(reason).trim(), userId, now(), now(), r.id);
    audit(userId, 'record.void', 'record', r.id, { record_number: r.record_number, reason }, ip);
  });
}

// Hapus (khusus admin utama, dicek di rute): data dipindah ke records_trash utuh + alasan, bisa dipulihkan.
// Nomor resmi tidak dipakai ulang karena penghitung tidak dimundurkan.
function deleteRecord(id, userId, reason, ip) {
  if (!String(reason || '').trim()) throw new FormError('Alasan penghapusan wajib diisi.');
  return tx(() => {
    const r = q('SELECT * FROM records WHERE id = ?').get(Number(id));
    if (!r) throw new FormError('Data tidak ditemukan.', null, 'NOT_FOUND');
    const ts = now();
    q(`INSERT INTO records_trash (record_id, form_id, record_json, reason, deleted_by, deleted_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(r.id, r.form_id, JSON.stringify(r), String(reason).trim().slice(0, 300), userId, ts);
    q('DELETE FROM records WHERE id = ?').run(r.id);
    audit(userId, 'record.delete', 'record', r.id, { record_number: r.record_number, reg_code: r.reg_code, status: r.status, reason: String(reason).trim() }, ip);
    return r;
  });
}
function restoreRecord(trashId, userId, ip) {
  return tx(() => {
    const t = q('SELECT * FROM records_trash WHERE id = ?').get(Number(trashId));
    if (!t) throw new FormError('Data terhapus tidak ditemukan.', null, 'NOT_FOUND');
    if (!q('SELECT 1 FROM forms WHERE id = ?').get(t.form_id)) throw new FormError('Form data ini sudah tidak ada.');
    const r = JSON.parse(t.record_json);
    if (q('SELECT 1 FROM records WHERE id = ?').get(r.id)) delete r.id; // id sudah dipakai: beri id baru
    const cols = q('PRAGMA table_info(records)').all().map((c) => c.name).filter((c) => c in r);
    const id = q(`INSERT INTO records (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => r[c])).id;
    q('DELETE FROM records_trash WHERE id = ?').run(t.id);
    audit(userId, 'record.restore', 'record', id, { record_number: r.record_number, dari_id: t.record_id }, ip);
    return id;
  });
}
function listTrash() {
  return q(`SELECT t.*, f.title AS form_title, u.name AS deleted_by_name FROM records_trash t
      LEFT JOIN forms f ON f.id = t.form_id LEFT JOIN users u ON u.id = t.deleted_by ORDER BY t.id DESC LIMIT 500`).all()
    .map((t) => ({ ...t, record: JSON.parse(t.record_json) }));
}

function editRecord(id, raw, userId, ip) {
  return tx(() => {
    const r = getRecord(id);
    requireStatus(r, ['baru', 'menunggu', 'tercatat']);
    const form = getForm(r.form_id);
    const clean = assertValid(form, raw);
    // Pertahankan jawaban field yang sudah diarsipkan
    const merged = { ...r.answers, ...clean };
    for (const f of form.fields) if (f.type !== 'section' && !(f.field_key in clean)) delete merged[f.field_key];
    const changes = {};
    for (const f of form.fields) {
      const a = JSON.stringify(r.answers[f.field_key] ?? null);
      const b = JSON.stringify(merged[f.field_key] ?? null);
      if (a !== b) changes[f.label] = { dari: r.answers[f.field_key] ?? null, ke: merged[f.field_key] ?? null };
    }
    if (!Object.keys(changes).length) return 0;
    q('UPDATE records SET answers_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(merged), now(), r.id);
    audit(userId, 'record.edit', 'record', r.id, { perubahan: changes }, ip);
    return Object.keys(changes).length;
  });
}

function listRecords({ formId = null, formIds = null, status = null, search = '', from = null, to = null, source = null, page = 1, perPage = 50 } = {}) {
  const w = ['1 = 1'];
  const a = [];
  if (Array.isArray(formIds)) w.push(formIds.length ? `r.form_id IN (${formIds.map(Number).filter(Number.isInteger).join(',')})` : '0');
  if (formId) { w.push('r.form_id = ?'); a.push(Number(formId)); }
  if (status) { w.push('r.status = ?'); a.push(status); }
  if (source) { w.push('r.source = ?'); a.push(source); }
  if (from) { w.push('r.created_at >= ?'); a.push(`${from} 00:00:00`); }
  if (to) { w.push('r.created_at <= ?'); a.push(`${to} 23:59:59`); }
  if (search) {
    const s = `%${String(search).replace(/[%_]/g, '').slice(0, 60)}%`;
    w.push('(r.record_number LIKE ? OR r.reg_code LIKE ? OR r.answers_json LIKE ?)');
    a.push(s, s, s);
  }
  const where = w.join(' AND ');
  const total = q(`SELECT COUNT(*) AS n FROM records r WHERE ${where}`).get(...a).n;
  const rows = q(`SELECT r.*, f.title AS form_title, u.name AS created_by_name FROM records r
      JOIN forms f ON f.id = r.form_id LEFT JOIN users u ON u.id = r.created_by
      WHERE ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`)
    .all(...a, perPage, (Math.max(page, 1) - 1) * perPage)
    .map((r) => ({ ...r, answers: JSON.parse(r.answers_json) }));
  return { total, rows, page, pages: Math.max(1, Math.ceil(total / perPage)) };
}

function listColumns(form) {
  const inputs = form.fields.filter((f) => f.type !== 'section');
  const chosen = inputs.filter((f) => f.show_in_list);
  return (chosen.length ? chosen : inputs.slice(0, 2)).slice(0, 4);
}

function displayValue(v) {
  if (v === undefined || v === null || v === '') return '';
  return Array.isArray(v) ? v.join(', ') : String(v);
}

// ---------------------------------------------------------------------
// Ringkasan & rekap
// ---------------------------------------------------------------------
function rekap(month) {
  const from = `${month}-01 00:00:00`;
  const to = `${month}-31 23:59:59`;
  const perForm = q(`SELECT f.id, f.title,
      SUM(CASE WHEN r.source = 'publik' THEN 1 ELSE 0 END) AS publik,
      SUM(CASE WHEN r.status = 'tercatat' THEN 1 ELSE 0 END) AS tercatat,
      SUM(CASE WHEN r.status = 'baru' THEN 1 ELSE 0 END) AS baru,
      SUM(CASE WHEN r.status = 'menunggu' THEN 1 ELSE 0 END) AS menunggu,
      SUM(CASE WHEN r.status = 'ditolak' THEN 1 ELSE 0 END) AS ditolak,
      SUM(CASE WHEN r.status = 'batal' THEN 1 ELSE 0 END) AS batal,
      COUNT(r.id) AS total
    FROM forms f LEFT JOIN records r ON r.form_id = f.id AND r.created_at BETWEEN ? AND ?
    GROUP BY f.id ORDER BY total DESC, f.title`).all(from, to);
  const perDay = q(`SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM records
    WHERE created_at BETWEEN ? AND ? AND status != 'ditolak' GROUP BY day ORDER BY day`).all(from, to);
  const perUser = q(`SELECT COALESCE(u.name, '(form publik)') AS name,
      SUM(CASE WHEN r.source = 'internal' THEN 1 ELSE 0 END) AS input,
      SUM(CASE WHEN r.source = 'publik' AND r.status IN ('tercatat','batal') THEN 1 ELSE 0 END) AS diproses
    FROM records r LEFT JOIN users u ON u.id = COALESCE(r.created_by, r.processed_by)
    WHERE r.created_at BETWEEN ? AND ? GROUP BY name ORDER BY input + diproses DESC`).all(from, to);
  return { perForm, perDay, perUser };
}

function exportRows(formId, filters = {}) {
  const form = getForm(formId, { includeArchived: true });
  const fields = form.fields.filter((f) => f.type !== 'section');
  const header = ['Nomor Resmi', 'Kode Pendaftaran', 'Waktu', 'Status', 'Sumber', 'Petugas',
    ...fields.map((f) => f.archived ? `${f.label} (diarsipkan)` : f.label), 'Catatan / Alasan'];
  const { rows } = listRecords({ formId, ...filters, page: 1, perPage: 100000 });
  const data = rows.reverse().map((r) => [
    r.record_number || '', r.reg_code || '', r.created_at, STATUS_LABEL[r.status], r.source === 'publik' ? 'Form publik' : 'Petugas',
    r.created_by_name || '',
    ...fields.map((f) => {
      const v = r.answers[f.field_key];
      return typeof v === 'number' ? v : displayValue(v);
    }),
    r.void_reason || r.reject_reason || r.note || '',
  ]);
  return { form, rows: [header, ...data] };
}

module.exports = {
  FIELD_TYPES, CHOICE, STATUS_LABEL, DEFAULT_CONSENT, FormError, issueNumber, requireStatus, parseIds,
  formatNumber, nextNumberPreview, getForm, listForms, saveForm, setFormActive, availability,
  answersFromBody, validateAnswers, submitPublic, createInternal, getRecord, processRecord, rejectRecord,
  voidRecord, editRecord, listRecords, listColumns, displayValue, rekap, exportRows, normalizeDef,
  canUse, allowedFormIds, formsForUser, deleteRecord, restoreRecord, listTrash,
};
