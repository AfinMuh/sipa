'use strict';
// Backup harian otomatis + backup manual + restore
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const db = require('./db');
const { now, pad } = require('./util');

const KEEP = 30;
const NAME_RE = /^sipa_\d{8}_\d{6}(_[a-z-]+)?\.db$/;

function defaultDir() {
  return process.env.SIPA_BACKUP_DIR || path.join(os.homedir(), 'Documents', 'SIPA_Backup');
}
function dirs() {
  const s = db.getSettings();
  const list = [s.backup_dir || defaultDir()];
  if (s.backup_dir2) list.push(s.backup_dir2);
  return list;
}

function stamp(d = new Date()) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function prune(dir) {
  const files = fs.readdirSync(dir).filter((f) => NAME_RE.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP))) {
    try { fs.unlinkSync(path.join(dir, f)); } catch { /* abaikan */ }
  }
}

function backupNow(tag = '') {
  const [main, ...extra] = dirs();
  fs.mkdirSync(main, { recursive: true });
  const name = `sipa_${stamp()}${tag ? '_' + tag : ''}.db`;
  const target = path.join(main, name);
  db.raw().exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  const errors = [];
  for (const d of extra) {
    try { fs.mkdirSync(d, { recursive: true }); fs.copyFileSync(target, path.join(d, name)); prune(d); }
    catch (e) { errors.push(`${d}: ${e.message}`); }
  }
  prune(main);
  db.setSettings({ last_backup_at: now(), last_backup_file: target, last_backup_error: errors.join('; ') });
  return { file: target, name, errors };
}

function list() {
  const dir = dirs()[0];
  if (!fs.existsSync(dir)) return { dir, files: [] };
  const files = fs.readdirSync(dir).filter((f) => NAME_RE.test(f)).sort().reverse()
    .map((f) => ({ name: f, size: fs.statSync(path.join(dir, f)).size }));
  return { dir, files };
}

function pathOf(name) {
  if (!NAME_RE.test(String(name))) return null;
  const p = path.join(dirs()[0], name);
  return fs.existsSync(p) ? p : null;
}

function verify(file) {
  const t = new DatabaseSync(file, { readOnly: true });
  try {
    const ok = t.prepare('PRAGMA integrity_check').get();
    const hasUsers = t.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
    if (Object.values(ok)[0] !== 'ok' || !hasUsers) throw new Error('File backup rusak atau bukan database SIPA.');
  } finally { t.close(); }
}

// Restore: backup kondisi sekarang dulu, lalu ganti file database
function restore(name) {
  const src = pathOf(name);
  if (!src) throw new Error('File backup tidak ditemukan.');
  verify(src);
  const safety = backupNow('sebelum-restore');
  const target = db.file();
  db.close();
  try {
    for (const ext of ['-wal', '-shm']) fs.rmSync(target + ext, { force: true });
    fs.copyFileSync(src, target);
  } finally {
    db.open(target);
  }
  return safety.name;
}

let timer = null;
function startScheduler(log) {
  const tick = () => {
    try {
      const last = db.getSetting('last_backup_at', '');
      if (last.slice(0, 10) !== now().slice(0, 10)) {
        const r = backupNow('harian');
        log(`Backup harian: ${r.file}${r.errors.length ? ' | gagal salin: ' + r.errors.join('; ') : ''}`);
      }
    } catch (e) {
      db.setSettings({ last_backup_error: e.message });
      log(`Backup gagal: ${e.message}`);
    }
  };
  setTimeout(tick, 60 * 1000);
  timer = setInterval(tick, 30 * 60 * 1000);
  timer.unref();
}

module.exports = { backupNow, list, pathOf, restore, startScheduler, defaultDir, dirs };
