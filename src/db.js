'use strict';
// Database SQLite bawaan Node (node:sqlite) — tanpa modul native, aman dibundel jadi .exe
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { now } = require('./util');

// Tabel records dipakai juga oleh migrasi (SQLite tidak bisa mengubah CHECK tanpa membangun ulang tabel)
// Status: baru (isian publik) -> menunggu (perlu persetujuan) -> tercatat (dapat nomor) / ditolak; tercatat -> batal
const RECORDS_DDL = (name) => `CREATE TABLE IF NOT EXISTS ${name} (
  id INTEGER PRIMARY KEY,
  form_id INTEGER NOT NULL REFERENCES forms(id),
  source TEXT NOT NULL CHECK (source IN ('internal','publik')),
  status TEXT NOT NULL CHECK (status IN ('baru','menunggu','tercatat','ditolak','batal')),
  reg_code TEXT,
  record_number TEXT,
  answers_json TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  device_id TEXT,
  ip_address TEXT,
  user_agent TEXT,
  consent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  processed_by INTEGER REFERENCES users(id),
  processed_at TEXT,
  note TEXT,
  reject_reason TEXT,
  void_reason TEXT,
  voided_by INTEGER REFERENCES users(id),
  voided_at TEXT,
  approval_by INTEGER REFERENCES users(id),
  approval_for INTEGER REFERENCES users(id),
  approval_at TEXT,
  approval_note TEXT
);`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operator','viewer')),
  active INTEGER NOT NULL DEFAULT 1,
  is_owner INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT
);
CREATE TABLE IF NOT EXISTS forms (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  is_public INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  number_code TEXT NOT NULL,
  number_format TEXT NOT NULL DEFAULT '{KODE}/{NO}/{ROMAWI}/{THN}',
  number_reset TEXT NOT NULL DEFAULT 'tahunan' CHECK (number_reset IN ('tahunan','bulanan','tidak')),
  number_pad INTEGER NOT NULL DEFAULT 4,
  reg_prefix TEXT NOT NULL DEFAULT 'REG',
  success_message TEXT,
  consent_text TEXT,
  open_at TEXT,
  close_at TEXT,
  max_responses INTEGER,
  one_per_device INTEGER NOT NULL DEFAULT 0,
  approval INTEGER NOT NULL DEFAULT 0,
  approvers_json TEXT,
  distrib_json TEXT,
  guide_text TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS form_fields (
  id INTEGER PRIMARY KEY,
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,
  position INTEGER NOT NULL,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  help_text TEXT,
  placeholder TEXT,
  required INTEGER NOT NULL DEFAULT 0,
  options_json TEXT,
  min_select INTEGER,
  max_select INTEGER,
  show_in_list INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  UNIQUE (form_id, field_key)
);
CREATE INDEX IF NOT EXISTS idx_fields_form ON form_fields(form_id, position);
CREATE TABLE IF NOT EXISTS counters (
  scope TEXT PRIMARY KEY, value INTEGER NOT NULL
);
${RECORDS_DDL('records')}
CREATE UNIQUE INDEX IF NOT EXISTS ux_records_number ON records(form_id, record_number) WHERE record_number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_records_reg ON records(form_id, reg_code) WHERE reg_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_records_form_time ON records(form_id, created_at);
CREATE INDEX IF NOT EXISTS idx_records_status ON records(status, created_at);
CREATE INDEX IF NOT EXISTS idx_records_device ON records(device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_records_ip ON records(ip_address, created_at);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  detail_json TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(created_at);
-- Chat antar petugas. Ruang 'all' (id 1) = semua petugas aktif, anggotanya implisit.
-- 'dm' = 2 orang (dm_key "idKecil:idBesar"), 'group' = anggota di chat_members.
-- Data yang dihapus admin utama: salinan utuh, bisa dipulihkan. Nomor resmi tidak dipakai ulang.
CREATE TABLE IF NOT EXISTS records_trash (
  id INTEGER PRIMARY KEY,
  record_id INTEGER NOT NULL,
  form_id INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  deleted_by INTEGER REFERENCES users(id),
  deleted_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_rooms (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('all','dm','group')),
  name TEXT,
  dm_key TEXT UNIQUE,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_members (
  room_id INTEGER NOT NULL REFERENCES chat_rooms(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  last_read_id INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES chat_rooms(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_room ON chat_messages(room_id, id);
-- Delegasi persetujuan: from_user (penyetuju) mewakilkan ke to_user selama start..end (tanggal, inklusif)
CREATE TABLE IF NOT EXISTS delegations (
  id INTEGER PRIMARY KEY,
  from_user INTEGER NOT NULL REFERENCES users(id),
  to_user INTEGER NOT NULL REFERENCES users(id),
  form_id INTEGER REFERENCES forms(id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  revoked_by INTEGER REFERENCES users(id),
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_delegations_to ON delegations(to_user, end_date);
-- Add-on Penawaran: penanda tangan, format (template) surat, dan surat penawaran yang diterbitkan
CREATE TABLE IF NOT EXISTS quote_signers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  title TEXT,
  label TEXT,
  level INTEGER NOT NULL DEFAULT 1,
  user_id INTEGER REFERENCES users(id),
  sign_image TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS quote_templates (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  number_code TEXT NOT NULL,
  number_format TEXT NOT NULL DEFAULT '{NO}/{KODE}/{ROMAWI}/{THN}',
  number_reset TEXT NOT NULL DEFAULT 'tahunan' CHECK (number_reset IN ('tahunan','bulanan','tidak')),
  number_pad INTEGER NOT NULL DEFAULT 3,
  kop_mode TEXT NOT NULL DEFAULT 'kantor' CHECK (kop_mode IN ('kantor','teks','gambar','tanpa')),
  kop_logo TEXT,
  kop_text TEXT,
  kop_image TEXT,
  body TEXT NOT NULL,
  closing TEXT,
  footer TEXT,
  fields_json TEXT,
  items_enabled INTEGER NOT NULL DEFAULT 1,
  tax_percent REAL NOT NULL DEFAULT 0,
  signers_json TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES quote_templates(id),
  number TEXT NOT NULL,
  letter_date TEXT NOT NULL,
  values_json TEXT NOT NULL,
  items_json TEXT,
  signers_json TEXT,
  snapshot_json TEXT NOT NULL,
  total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'terbit' CHECK (status IN ('terbit','batal')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL,
  void_reason TEXT,
  voided_by INTEGER REFERENCES users(id),
  voided_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_quotes_number ON quotes(template_id, number);
CREATE INDEX IF NOT EXISTS idx_quotes_time ON quotes(created_at);
INSERT OR IGNORE INTO chat_rooms (id, kind, name, created_at)
  VALUES (1, 'all', 'Semua Petugas', strftime('%Y-%m-%d %H:%M:%S', 'now', 'localtime'));
`;

let db = null;
let dbFile = null;
const cache = new Map();

function open(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  dbFile = file;
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA);
  migrate();
  cache.clear();
  return db;
}

// Kolom baru untuk database lama (CREATE TABLE IF NOT EXISTS tidak menambah kolom)
function migrate() {
  const has = (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
  if (!has('forms', 'print_json')) db.exec('ALTER TABLE forms ADD COLUMN print_json TEXT');
  if (!has('forms', 'approval')) db.exec('ALTER TABLE forms ADD COLUMN approval INTEGER NOT NULL DEFAULT 0');
  if (!has('forms', 'approvers_json')) db.exec('ALTER TABLE forms ADD COLUMN approvers_json TEXT');
  if (!has('users', 'theme')) db.exec('ALTER TABLE users ADD COLUMN theme TEXT'); // tampilan pilihan akun (kosong = ikuti kantor)
  // v0.7: distribusi form ke operator, panduan per form, form contoh, admin utama
  if (!has('forms', 'distrib_json')) db.exec('ALTER TABLE forms ADD COLUMN distrib_json TEXT');
  if (!has('forms', 'guide_text')) db.exec('ALTER TABLE forms ADD COLUMN guide_text TEXT');
  if (!has('forms', 'is_sample')) db.exec('ALTER TABLE forms ADD COLUMN is_sample INTEGER NOT NULL DEFAULT 0');
  if (!has('users', 'is_owner')) db.exec('ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0');
  // Selalu ada tepat satu admin utama (bila ada admin): admin aktif paling awal
  if (!db.prepare('SELECT 1 FROM users WHERE is_owner = 1').get()) {
    db.prepare("UPDATE users SET is_owner = 1 WHERE id = (SELECT id FROM users WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1)").run();
  }
  // v0.4: status 'menunggu' + kolom persetujuan -> bangun ulang tabel records (data & id tetap)
  const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'records'").get().sql;
  if (!sql.includes("'menunggu'")) {
    const cols = db.prepare('PRAGMA table_info(records)').all().map((c) => c.name).join(', ');
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const i of db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'records' AND sql IS NOT NULL").all()) {
        db.exec(`DROP INDEX ${i.name}`);
      }
      db.exec('ALTER TABLE records RENAME TO records_old');
      db.exec(RECORDS_DDL('records'));
      db.exec(`INSERT INTO records (${cols}) SELECT ${cols} FROM records_old`);
      db.exec('DROP TABLE records_old');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
    db.exec(SCHEMA); // indeks dibuat lagi
  }
}

function close() {
  cache.clear();
  if (db) { try { db.close(); } catch { /* sudah tertutup */ } }
  db = null;
}

const file = () => dbFile;
const raw = () => db;

// Statement ter-cache; parameter undefined/boolean diubah ke tipe yang diterima SQLite
function clean(args) {
  return args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? (a ? 1 : 0) : a));
}
function q(sql) {
  let s = cache.get(sql);
  if (!s) { s = db.prepare(sql); cache.set(sql, s); }
  return {
    get: (...a) => s.get(...clean(a)),
    all: (...a) => s.all(...clean(a)),
    run: (...a) => {
      const r = s.run(...clean(a));
      return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
    },
  };
}

// Transaksi dengan kunci tulis di awal (BEGIN IMMEDIATE) — mencegah nomor dobel
let depth = 0;
function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* abaikan */ }
    throw e;
  } finally {
    depth--;
  }
}

function getSettings() {
  return Object.fromEntries(q('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
}
function getSetting(key, def = '') {
  const r = q('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? r.value : def;
}
function setSettings(obj) {
  tx(() => {
    for (const [k, v] of Object.entries(obj)) {
      q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(k, v == null ? '' : String(v));
    }
  });
}

function audit(userId, action, entity, entityId, detail, ip) {
  q(`INSERT INTO audit_log (user_id, action, entity, entity_id, detail_json, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(userId ?? null, action, entity, entityId ?? null, detail ? JSON.stringify(detail) : null, ip ?? null, now());
}

module.exports = { open, close, file, raw, q, tx, getSettings, getSetting, setSettings, audit };
