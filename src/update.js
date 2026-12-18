'use strict';
// Update aplikasi dari GitHub Releases (github.com/AfinMuh/sipa), meniru alur app Murotal & Adzan (electron-updater):
//   cek otomatis (3 menit setelah server nyala, lalu tiap 6 jam) -> unduh otomatis di latar -> cocokkan ukuran + SHA-256
//   -> pasang senyap saat SIPA sedang tidak dipakai petugas (10 menit tanpa aktivitas) -> SIPA menyala lagi sendiri.
// Bisa dimatikan: Pengaturan -> Update aplikasi -> Update otomatis. Admin juga bisa cek/pasang manual kapan saja.
// Butuh internet di komputer server saat cek/unduh saja; tanpa internet SIPA tetap berjalan normal.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const db = require('./db');
const { VERSION, now } = require('./util');

const REPO = 'AfinMuh/sipa';
const API = process.env.SIPA_UPDATE_API || `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
const DRY_RUN = process.env.SIPA_UPDATE_DRYRUN === '1'; // uji: unduh & periksa, tapi tidak menjalankan installer
const ASSET = 'SIPA.exe';

// Keadaan proses update (satu per server)
const state = { status: 'idle', info: null, received: 0, total: 0, file: null, error: null, at: null, auto: false, lastCheck: null, by: null };

const ms = (env, def) => Number(process.env[env]) || def;
const FIRST_CHECK_MS = ms('SIPA_UPDATE_FIRST_MS', 3 * 60 * 1000);
const CHECK_EVERY_MS = ms('SIPA_UPDATE_EVERY_MS', 6 * 60 * 60 * 1000);
const TRY_INSTALL_MS = ms('SIPA_UPDATE_TRY_MS', 60 * 1000);
const IDLE_MS = ms('SIPA_UPDATE_IDLE_MS', 10 * 60 * 1000);

// Aktivitas petugas terakhir (diisi middleware; polling chat & cek latar tidak dihitung)
let lastActivity = 0;
const touch = () => { lastActivity = Date.now(); };
const idleFor = () => Date.now() - lastActivity;
const autoEnabled = () => db.getSetting('auto_update', '1') !== '0';

// "0.2.0" > "0.1.0-pilot"; versi tanpa akhiran (rilis) > versi dengan akhiran (pra-rilis) yang intinya sama
function parse(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || '' } : null;
}
function compare(a, b) {
  const x = parse(a); const y = parse(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

const updateDir = () => path.join(path.dirname(db.file()), 'update');

function friendly(e) {
  const code = (e && (e.cause && e.cause.code)) || (e && e.code) || '';
  if (e && e.name === 'TimeoutError') return 'Server update tidak menjawab (waktu habis). Periksa internet komputer ini lalu coba lagi.';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ENETUNREACH|ETIMEDOUT/.test(code) || /fetch failed/.test(String(e && e.message))) {
    return 'Tidak bisa terhubung ke server update. Komputer server perlu internet untuk cek update. SIPA tetap bisa dipakai seperti biasa.';
  }
  return (e && e.message) || String(e);
}

async function check() {
  if (['checking', 'downloading', 'ready', 'installing'].includes(state.status)) return state.info;
  state.status = 'checking'; state.error = null; state.lastCheck = now();
  try {
    const res = await fetch(API, {
      headers: { 'User-Agent': 'SIPA-updater', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) throw new Error('Belum ada versi SIPA yang diterbitkan.');
    if (!res.ok) throw new Error(`Server update menjawab ${res.status}. Coba lagi beberapa saat lagi.`);
    const r = await res.json();
    const asset = (r.assets || []).find((a) => a.name === ASSET);
    const latest = String(r.tag_name || '').replace(/^v/i, '');
    state.info = {
      latest, current: VERSION, newer: compare(latest, VERSION) > 0, name: r.name || r.tag_name, notes: r.body || '',
      published: r.published_at || '', page: r.html_url || RELEASES_PAGE,
      url: asset ? asset.browser_download_url : null, size: asset ? asset.size : 0,
      sha256: asset && /^sha256:[0-9a-f]{64}$/i.test(asset.digest || '') ? asset.digest.slice(7).toLowerCase() : null,
    };
    if (!asset && state.info.newer) throw new Error(`Rilis ${latest} belum punya file ${ASSET}. Coba lagi nanti.`);
    state.status = 'checked'; state.at = now();
    return state.info;
  } catch (e) {
    state.status = 'error'; state.error = friendly(e);
    throw new Error(state.error);
  }
}

// Unduh di latar; halaman update menampilkan kemajuan
function startDownload(log) {
  const info = state.info;
  if (!info || !info.newer || !info.url) throw new Error('Cek update dulu.');
  if (state.status === 'downloading') return;
  state.status = 'downloading'; state.received = 0; state.total = info.size || 0; state.error = null; state.file = null;
  (async () => {
    fs.mkdirSync(updateDir(), { recursive: true });
    // Sisa unduhan lama (±85 MB per file) dibuang dulu
    for (const f of fs.readdirSync(updateDir())) { try { fs.rmSync(path.join(updateDir(), f), { force: true }); } catch { /* sedang dipakai */ } }
    const final = path.join(updateDir(), `SIPA-${info.latest.replace(/[^0-9A-Za-z.-]/g, '')}.exe`);
    const part = final + '.part';
    try {
      const res = await fetch(info.url, { headers: { 'User-Agent': 'SIPA-updater' }, signal: AbortSignal.timeout(30 * 60 * 1000) });
      if (!res.ok || !res.body) throw new Error(`Unduhan gagal (${res.status}). Coba lagi.`);
      if (!state.total) state.total = Number(res.headers.get('content-length')) || 0;
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(part);
      let first = null;
      for await (const chunk of res.body) {
        if (!first) first = Buffer.from(chunk.slice(0, 2));
        hash.update(chunk); state.received += chunk.length;
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      }
      await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
      if (info.size && state.received !== info.size) throw new Error('Ukuran file unduhan tidak cocok (unduhan terputus?). Coba lagi.');
      if (!first || first.toString('latin1') !== 'MZ') throw new Error('File unduhan bukan program Windows. Update dibatalkan.');
      const sum = hash.digest('hex');
      if (info.sha256 && sum !== info.sha256) throw new Error('Sidik file (SHA-256) tidak cocok dengan rilis resmi. File dibuang, update dibatalkan.');
      fs.renameSync(part, final);
      state.file = final; state.sha256 = sum; state.status = 'ready';
      log(`Update ${info.latest} terunduh: ${final} (sha256 ${sum})`);
    } catch (e) {
      try { fs.rmSync(part, { force: true }); } catch { /* abaikan */ }
      state.status = 'error'; state.error = friendly(e);
      log(`Update gagal diunduh: ${state.error}`);
    }
  })();
}

// Jalankan SIPA.exe baru dengan --update: installer senyap (tanpa jendela, tanpa UAC karena firewall sudah dibuka saat
// instalasi pertama) yang menghentikan server ini, menyalin, lalu menyalakan SIPA lagi (jendela dibuka lagi bila tadi terbuka).
// Lewat Start-Process agar tidak ikut mati bersama proses ini (job object libuv di Windows).
function install(by = 'admin') {
  if (state.status !== 'ready' || !state.file || !fs.existsSync(state.file)) throw new Error('File update belum siap. Unduh dulu.');
  state.by = by;
  if (DRY_RUN) { // uji: tidak ada installer; catat lalu kembali siaga agar skenario berikutnya bisa jalan
    state.dryInstalled = { version: state.info.latest, by, at: now() };
    state.status = 'idle';
    return { dryRun: true, file: state.file };
  }
  if (process.platform !== 'win32' || !process.execPath.toLowerCase().endsWith('sipa.exe')) {
    throw new Error('Pasang otomatis hanya untuk SIPA.exe di Windows. Jalankan file ini secara manual: ' + state.file);
  }
  const ps = `Start-Process -FilePath '${state.file.replace(/'/g, "''")}' -ArgumentList '--update' -WindowStyle Hidden`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true });
  if (r.status !== 0) throw new Error('Installer update gagal dijalankan: ' + String(r.stderr || '').trim());
  state.status = 'installing';
  return { dryRun: false, file: state.file };
}

// ---------------------------------------------------------------- otomatis (seperti electron-updater)
// enabled: hanya SIPA.exe yang terpasang (bukan --portable / kode sumber), atau mode uji (SIPA_UPDATE_DRYRUN=1)
function startAuto({ log, enabled, beforeInstall }) {
  state.auto = !!enabled;
  if (!enabled) return;
  const auto = async () => {
    if (!autoEnabled()) return;
    try {
      const i = await check();
      if (i && i.newer && i.url && state.status === 'checked') {
        log(`Update otomatis: versi ${i.latest} tersedia, mengunduh...`);
        startDownload(log);
      }
    } catch (e) { log(`Update otomatis: ${e.message}`); }
  };
  const tryInstall = () => {
    if (state.status !== 'ready' || !autoEnabled()) return;
    if (idleFor() < IDLE_MS) return; // tunggu sampai petugas tidak sedang memakai SIPA
    try {
      if (beforeInstall) beforeInstall(state.info.latest);
      const r = install('otomatis');
      log(`Update otomatis ${state.info.latest} dipasang${r.dryRun ? ' (mode uji, installer tidak dijalankan)' : ''}.`);
    } catch (e) { state.status = 'error'; state.error = e.message; log(`Update otomatis gagal dipasang: ${e.message}`); }
  };
  setTimeout(auto, FIRST_CHECK_MS).unref();
  setInterval(auto, CHECK_EVERY_MS).unref();
  setInterval(tryInstall, TRY_INSTALL_MS).unref();
}

module.exports = { state, check, startDownload, install, startAuto, touch, idleFor, autoEnabled, compare, RELEASES_PAGE, REPO, DRY_RUN, IDLE_MS };
