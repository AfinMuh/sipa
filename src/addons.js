'use strict';
// Registri fitur add-on. Edisi "open" (uji): semua add-on tersedia dan bisa dinyalakan/dimatikan admin.
// Nanti edisi berlisensi cukup mengganti available() agar memeriksa lisensi (lihat docs/PRD.md, Fase 2).
const db = require('./db');
const { HttpError } = require('./http');

const EDITION = 'open';

const ADDONS = {
  penawaran: {
    name: 'Penawaran',
    desc: 'Surat penawaran dengan format sendiri: kop, isi template, isian yang berganti, tabel harga, penutup, dan tanda tangan bertingkat.',
    defaultOn: true,
  },
};

// Boleh dipakai di edisi ini? (edisi open: selalu ya)
function available(key) {
  return EDITION === 'open' && !!ADDONS[key];
}

function enabled(key) {
  if (!available(key)) return false;
  const v = db.getSetting(`addon_${key}`, '');
  return v === '' ? ADDONS[key].defaultOn : v === '1';
}

function setEnabled(key, on, userId, ip) {
  if (!available(key)) throw new Error('Add-on tidak dikenal.');
  db.tx(() => {
    db.setSettings({ [`addon_${key}`]: on ? '1' : '0' });
    db.audit(userId, on ? 'addon.enable' : 'addon.disable', 'addon', null, { addon: key }, ip);
  });
}

function require_(key) {
  if (!enabled(key)) throw new HttpError(404, `Fitur ${ADDONS[key] ? ADDONS[key].name : key} tidak aktif. Admin bisa menyalakannya di Pengaturan → Add-on.`);
}

const list = () => Object.entries(ADDONS).map(([key, a]) => ({ key, ...a, available: available(key), enabled: enabled(key) }));

module.exports = { EDITION, ADDONS, available, enabled, setEnabled, require: require_, list };
