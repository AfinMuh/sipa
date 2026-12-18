'use strict';
const crypto = require('node:crypto');

const VERSION = '0.7.0'; // samakan dengan package.json (build.mjs memeriksa)

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

// Waktu lokal 'YYYY-MM-DD HH:MM:SS' — urutan string = urutan waktu
function now(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
         `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
const today = () => now().slice(0, 10);
const thisMonth = () => now().slice(0, 7);

const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const BLN = BULAN.map((b) => b.slice(0, 3));

function fmtDate(s, withTime = true) {
  if (!s) return '';
  const [d, t] = String(s).split(' ');
  const [y, m, day] = d.split('-');
  if (!y || !m || !day) return String(s);
  const base = `${Number(day)} ${BLN[Number(m) - 1]} ${y}`;
  return withTime && t ? `${base} ${t.slice(0, 5)}` : base;
}

function fmtMonth(ym) {
  const [y, m] = String(ym).split('-');
  return `${BULAN[Number(m) - 1] || ''} ${y}`;
}

const token = (n = 32) => crypto.randomBytes(n).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// 'YYYY-MM-DDTHH:MM' (input datetime-local) -> 'YYYY-MM-DD HH:MM:00'
function fromDatetimeLocal(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]}:00` : null;
}
function toDatetimeLocal(v) {
  return v ? String(v).slice(0, 16).replace(' ', 'T') : '';
}

function intOrNull(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

module.exports = {
  VERSION, esc, pad, now, today, thisMonth, ROMAWI, BULAN, fmtDate, fmtMonth,
  token, sha256, fromDatetimeLocal, toDatetimeLocal, intOrNull,
};
