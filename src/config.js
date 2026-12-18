'use strict';
// Lokasi folder & port SIPA. Dipakai main.js, net.js, dan (aturan yang sama) ui/SipaApp.cs.
//
// Port: variabel lingkungan SIPA_PORT / SIPA_PUBLIC_PORT  >  data\config.json  >  bawaan 7420 / 7421.
// Bawaan sengaja bukan 3000/8080/5000 yang sering dipakai aplikasi lain (Docker, Node, Flask...).
// config.json ditulis installer; bila port bawaan dipakai aplikasi lain, installer memilih pasangan lain yang kosong.
// Teknisi boleh mengubah config.json lalu menjalankan SIPA.exe (installer) lagi agar firewall ikut diperbarui.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const isWin = process.platform === 'win32';
const DEFAULT_STAFF = 7420;
const DEFAULT_PUBLIC = 7421;
const LEGACY = [3000, 3001]; // bawaan v0.1/v0.2; dipertahankan untuk instalasi lama (poster QR sudah tercetak)

const appHome = process.env.SIPA_HOME || (isWin
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'SIPA')
  : path.join(os.homedir(), '.sipa'));
const dataDir = process.env.SIPA_DATA || path.join(appHome, 'data');
const installDir = path.join(appHome, 'app');
const configFile = path.join(dataDir, 'config.json');

const validPort = (n) => Number.isInteger(n) && n >= 1024 && n <= 65535;

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configFile, 'utf8')) || {}; } catch { return {}; }
}

function resolvePorts() {
  const c = readConfig();
  const pick = (env, key, def) => {
    const e = Number(process.env[env]);
    if (validPort(e)) return e;
    const v = Number(c[key]);
    return validPort(v) ? v : def;
  };
  return { staff: pick('SIPA_PORT', 'port', DEFAULT_STAFF), public: pick('SIPA_PUBLIC_PORT', 'publicPort', DEFAULT_PUBLIC) };
}

function writePorts(staff, pub) {
  fs.mkdirSync(dataDir, { recursive: true });
  const c = readConfig();
  c.port = staff; c.publicPort = pub;
  c._catatan = 'Port SIPA. Ubah bila bentrok dengan aplikasi lain, lalu jalankan SIPA.exe (installer) lagi agar firewall ikut diperbarui.';
  fs.writeFileSync(configFile, JSON.stringify(c, null, 2) + '\n');
}

// Dipanggil installer (instalasi pertama / ulang, bukan update senyap) sebelum server dinyalakan.
// isFree(port) -> Promise<bool>: port kosong atau dipegang SIPA sendiri.
async function choosePorts(isFree) {
  if (validPort(Number(process.env.SIPA_PORT))) return resolvePorts(); // diatur teknisi/uji lewat variabel lingkungan
  const c = readConfig();
  if (validPort(Number(c.port)) && validPort(Number(c.publicPort))) return resolvePorts();
  const candidates = [];
  // Instalasi lama yang sudah punya data: pertahankan 3000/3001 bila masih kosong
  if (fs.existsSync(path.join(dataDir, 'sipa.db'))) candidates.push(LEGACY);
  for (let i = 0; i < 30; i++) candidates.push([DEFAULT_STAFF + i * 10, DEFAULT_PUBLIC + i * 10]);
  for (const [s, p] of candidates) {
    if ((await isFree(s)) && (await isFree(p))) { writePorts(s, p); return { staff: s, public: p }; }
  }
  throw new Error('Tidak menemukan port kosong untuk SIPA. Hubungi teknisi.');
}

// Update senyap tanpa config.json = instalasi v0.2 atau lebih lama: firewall dibuka untuk 3000/3001 -> tetap pakai itu
function ensureLegacyConfig() {
  const c = readConfig();
  if (validPort(Number(c.port)) || validPort(Number(process.env.SIPA_PORT))) return;
  writePorts(LEGACY[0], LEGACY[1]);
}

module.exports = {
  isWin, appHome, dataDir, installDir, configFile, DEFAULT_STAFF, DEFAULT_PUBLIC,
  resolvePorts, writePorts, choosePorts, ensureLegacyConfig, readConfig,
};
