'use strict';
const crypto = require('node:crypto');
const { q, audit } = require('./db');
const { now, token, sha256 } = require('./util');

const SESSION_HOURS = 12;
const ROLE_LEVEL = { viewer: 1, operator: 2, admin: 3 };
const ROLE_LABEL = { admin: 'Admin', operator: 'Operator', viewer: 'Viewer' };

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 });
  return `s1$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(pw, stored) {
  const [v, s, h] = String(stored || '').split('$');
  if (v !== 's1' || !s || !h) return false;
  const expected = Buffer.from(h, 'base64');
  const got = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, got);
}

function validatePassword(pw) {
  if (!pw || String(pw).length < 6) return 'Password minimal 6 karakter.';
  if (String(pw).length > 128) return 'Password terlalu panjang.';
  return null;
}

function validateUsername(u) {
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(String(u || ''))) {
    return 'Username 3–32 karakter: huruf, angka, titik, minus, garis bawah.';
  }
  return null;
}

function hoursFromNow(h) {
  return now(new Date(Date.now() + h * 3600 * 1000));
}

function createSession(userId, ip) {
  const t = token(32);
  q('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(t), userId, now(), hoursFromNow(SESSION_HOURS), ip);
  q('UPDATE users SET last_login_at = ? WHERE id = ?').run(now(), userId);
  q('DELETE FROM sessions WHERE expires_at < ?').run(now());
  return t;
}

function userFromSession(t) {
  if (!t) return null;
  const h = sha256(t);
  const row = q(`SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
                 WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`).get(h, now());
  if (!row) return null;
  // Perpanjang sesi kalau tinggal < 11 jam (tidak menulis tiap request)
  if (row.expires_at < hoursFromNow(SESSION_HOURS - 1)) {
    q('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(hoursFromNow(SESSION_HOURS), h);
  }
  return { id: row.id, username: row.username, name: row.name, role: row.role, theme: row.theme || '', is_owner: !!row.is_owner };
}

function destroySession(t) {
  if (t) q('DELETE FROM sessions WHERE token_hash = ?').run(sha256(t));
}

function destroyUserSessions(userId) {
  q('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

// Batas percobaan login: 5 gagal / 15 menit per (username + IP)
const attempts = new Map();
function loginBlocked(username, ip) {
  const key = `${String(username).toLowerCase()}|${ip}`;
  const a = attempts.get(key);
  if (!a) return false;
  if (Date.now() - a.first > 15 * 60 * 1000) { attempts.delete(key); return false; }
  return a.count >= 5;
}
function loginFailed(username, ip) {
  const key = `${String(username).toLowerCase()}|${ip}`;
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > 15 * 60 * 1000) attempts.set(key, { count: 1, first: Date.now() });
  else a.count++;
}
function loginOk(username, ip) {
  attempts.delete(`${String(username).toLowerCase()}|${ip}`);
}

function login(username, password, ip) {
  if (loginBlocked(username, ip)) {
    return { error: 'Terlalu banyak percobaan gagal. Coba lagi 15 menit lagi.' };
  }
  const u = q('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  if (!u || !u.active || !verifyPassword(password, u.password_hash)) {
    loginFailed(username, ip);
    audit(u ? u.id : null, 'auth.login_failed', 'user', u ? u.id : null, { username }, ip);
    return { error: 'Username atau password salah.' };
  }
  loginOk(username, ip);
  audit(u.id, 'auth.login', 'user', u.id, null, ip);
  return { token: createSession(u.id, ip), user: u };
}

const can = (user, role) => !!user && ROLE_LEVEL[user.role] >= ROLE_LEVEL[role];
// Laporan, rekap & detail form: admin dan viewer (operator hanya mengisi form)
const canReport = (user) => !!user && (user.role === 'admin' || user.role === 'viewer');

module.exports = {
  ROLE_LABEL, hashPassword, verifyPassword, validatePassword, validateUsername,
  createSession, userFromSession, destroySession, destroyUserSessions, login, can, canReport,
};
