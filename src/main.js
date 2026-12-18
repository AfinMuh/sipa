'use strict';
// Peringatan "experimental" node:sqlite tidak perlu tampil ke pengguna
process.removeAllListeners('warning');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const netMod = require('node:net');
const { VERSION, token, now } = require('./util');

const isWin = process.platform === 'win32';
let isSea = false;
try { isSea = require('node:sea').isSea(); } catch { isSea = false; }
const flags = new Set(process.argv.filter((a) => a.startsWith('--')));

const config = require('./config');
const { dataDir, installDir } = config;
const installedExe = path.join(installDir, 'SIPA.exe');
const uiExe = path.join(installDir, 'SIPA-UI.exe');
// --serve: server tanpa jendela, dijalankan oleh SIPA-UI.exe (jendela aplikasi). Tidak ada konsol untuk dibaca,
// jadi error fatal cukup ditulis ke sipa.log (SIPA-UI menampilkannya) lalu keluar.
const hidden = process.argv.includes('--serve');
const logFile = path.join(dataDir, 'sipa.log');

function log(msg) {
  const line = `[${now()}] ${msg}`;
  console.log(line);
  try { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(logFile, line + '\n'); } catch { /* abaikan */ }
}

// Jendela konsol jangan langsung hilang — pengguna harus bisa membaca pesannya
function waitClose(code) {
  if (hidden || flags.has('--update')) return process.exit(code);
  if (process.stdin.isTTY) {
    console.error('  Tekan Enter untuk menutup jendela ini.');
    process.stdin.resume();
    process.stdin.once('data', () => process.exit(code));
  } else {
    setTimeout(() => process.exit(code), 60000);
  }
}
function fatal(msg) {
  console.error('\n  !!! ' + msg + '\n');
  try { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(logFile, `[${now()}] FATAL ${msg}\n`); } catch { /* abaikan */ }
  waitClose(1);
}

// Jendela aplikasi SIPA (WebView2) bila terpasang; kalau tidak ada (mode --portable / non-Windows) pakai browser
function openUi(url, serverOnly) {
  if (isWin && fs.existsSync(uiExe) && !flags.has('--portable')) {
    try {
      spawn(uiExe, serverOnly ? ['--server'] : [], { detached: true, stdio: 'ignore', cwd: installDir }).unref();
      return true;
    } catch { /* jatuh ke browser */ }
  }
  if (!serverOnly) openBrowser(url);
  return false;
}

function openBrowser(url) {
  try {
    if (isWin) spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch { /* abaikan */ }
}

// Windows mengizinkan dua program "mendengarkan" port yang sama (mis. Docker memakai SO_REUSEADDR):
// listen() tidak gagal, tapi koneksi bisa nyasar ke program lain. Jadi cek dulu: ada yang menjawab?
function portAnswers(port, host) {
  return new Promise((resolve) => {
    const s = netMod.connect({ port, host });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(800, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
async function portBusy(port) {
  return (await portAnswers(port, '127.0.0.1')) || (await portAnswers(port, '::1'));
}
// Nama program yang memakai port (hanya Windows, untuk pesan error yang jelas)
function portOwner(port) {
  if (!isWin) return '';
  try {
    const ns = spawnSync('netstat.exe', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true }).stdout || '';
    const pids = new Set();
    for (const line of ns.split(/\r?\n/)) {
      const m = line.trim().split(/\s+/);
      if (m.length >= 5 && /LISTEN/i.test(m[3]) && m[1].endsWith(':' + port)) pids.add(m[4]);
    }
    const names = [];
    for (const pid of pids) {
      const t = spawnSync('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true }).stdout || '';
      const name = (t.match(/^"([^"]+)"/m) || [])[1];
      if (name && !names.includes(name)) names.push(name);
    }
    return names.join(', ');
  } catch { return ''; }
}

async function main() {
  if (isWin) process.title = 'SIPA Server';
  const installer = require('./install');
  const runningFromInstall = path.resolve(process.execPath).toLowerCase() === installedExe.toLowerCase();
  const installerMode = isWin && isSea && !runningFromInstall && !flags.has('--portable') && !hidden && !flags.has('--uninstall');
  // Port ditentukan sebelum net.js dimuat: installer memilih port kosong (bawaan 7420/7421) dan menyimpannya di config.json
  if (installerMode) {
    try {
      if (flags.has('--update')) config.ensureLegacyConfig();
      else await config.choosePorts(async (p) => !(await portBusy(p)) || installer.ping(p));
    } catch (e) { return fatal(e.message); }
  }
  const net = require('./net');
  const ports = [net.PORT_STAFF, net.PORT_PUBLIC];

  // 1) Mode installer: exe dijalankan dari luar folder instalasi (mis. Downloads)
  if (isWin && isSea && flags.has('--uninstall')) {
    await installer.uninstall({ installedExe, dataDir, ports });
    return waitClose(0);
  }
  if (installerMode) {
    try {
      // --update: dipanggil server lama (update otomatis/admin) -> senyap, tanpa UAC, hasil ke sipa.log
      const silent = flags.has('--update');
      if (silent) log(`Update: memasang ${VERSION} dari ${process.execPath}`);
      await installer.install({ installDir, installedExe, dataDir, ports, silent });
      if (silent) log(`Update: ${VERSION} terpasang, SIPA dinyalakan lagi.`);
      setTimeout(() => process.exit(0), silent ? 1500 : 4000);
    } catch (e) {
      fatal(`Instalasi gagal: ${e.message}`);
    }
    return;
  }

  // 2) SIPA.exe terpasang dibuka langsung (bukan oleh jendela aplikasi)? Serahkan ke SIPA-UI.exe,
  //    yang menyalakan server tanpa konsol lalu membuka jendelanya.
  if (isWin && isSea && runningFromInstall && !hidden && !flags.has('--portable') && fs.existsSync(uiExe)) {
    openUi(null, flags.has('--startup'));
    return;
  }

  // 3) Sudah ada SIPA yang berjalan? Cukup buka jendela/browser
  if (await installer.ping(net.PORT_STAFF)) {
    if (hidden) return process.exit(0);
    console.log('  SIPA sudah berjalan. Membuka SIPA...');
    if (!flags.has('--startup')) openUi(`http://localhost:${net.PORT_STAFF}`, false);
    setTimeout(() => process.exit(0), 1500);
    return;
  }

  // 4) Jalankan server
  const db = require('./db');
  const backup = require('./backup');
  fs.mkdirSync(dataDir, { recursive: true });
  db.open(path.join(dataDir, 'sipa.db'));

  const shutdownKey = token(24);
  fs.writeFileSync(path.join(dataDir, 'instance.key'), shutdownKey);
  // Port yang sedang dipakai: installer/update menghentikan SIPA lewat port ini walau config.json sudah berubah
  fs.writeFileSync(path.join(dataDir, 'instance.port'), String(net.PORT_STAFF));

  const servers = [];
  const shutdown = (why) => {
    log(`Berhenti (${why}).`);
    for (const s of servers) s.close();
    try { db.close(); } catch { /* abaikan */ }
    setTimeout(() => process.exit(0), 300);
  };

  const admin = require('./routes-admin').build({ log, shutdownKey, onShutdown: (why) => shutdown(why || 'update') });
  const pub = require('./routes-public').build({ log });

  for (const [port, label] of [[net.PORT_STAFF, 'petugas'], [net.PORT_PUBLIC, 'form publik']]) {
    if (await portBusy(port)) {
      const who = portOwner(port);
      return fatal(`Port ${port} (${label}) sudah dipakai aplikasi lain${who ? ` (${who})` : ''}. ` +
        'Tutup aplikasi itu lalu jalankan SIPA lagi, atau hubungi teknisi.');
    }
  }

  // Dengarkan IPv4 + IPv6 sekaligus ('::'), agar http://localhost (sering ::1 di Windows) sampai ke SIPA.
  // Jika IPv6 dimatikan di PC ini, kembali ke IPv4 saja.
  const listenOn = (srv, port, host) => new Promise((resolve, reject) => {
    const onErr = (e) => { srv.off('listening', onOk); reject(e); };
    const onOk = () => { srv.off('error', onErr); resolve(); };
    srv.once('error', onErr); srv.once('listening', onOk);
    srv.listen(port, host);
  });
  const listen = (app, port, label) => new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => { app.handle(req, res); });
    srv.keepAliveTimeout = 5000;
    srv.headersTimeout = 15000;
    srv.requestTimeout = 30000;
    const busy = (e) => (e.code === 'EADDRINUSE'
      ? new Error(`Port ${port} (${label}) sudah dipakai aplikasi lain. Tutup aplikasi itu atau hubungi teknisi.`)
      : e);
    listenOn(srv, port, '::')
      .catch((e) => (e.code === 'EAFNOSUPPORT' || e.code === 'EADDRNOTAVAIL' ? listenOn(srv, port, '0.0.0.0') : Promise.reject(e)))
      .then(() => { srv.on('error', (e) => log(`ERROR server port ${port}: ${e.message}`)); servers.push(srv); resolve(); },
        (e) => reject(busy(e)));
  });

  try {
    await listen(admin, net.PORT_STAFF, 'petugas');
    await listen(pub, net.PORT_PUBLIC, 'form publik');
  } catch (e) {
    for (const s of servers) s.close();
    return fatal(e.message);
  }

  backup.startScheduler(log);

  // Versi berubah sejak terakhir jalan = hasil update -> catat di log aktivitas
  const prevVersion = db.getSetting('app_version', '');
  if (prevVersion !== VERSION) {
    if (prevVersion) {
      db.audit(null, 'app.updated', 'app', null, { from: prevVersion, to: VERSION }, null);
      log(`SIPA diperbarui: ${prevVersion} -> ${VERSION}`);
    }
    db.setSettings({ app_version: VERSION });
  }
  // Update otomatis dari GitHub (hanya SIPA.exe yang terpasang; atau mode uji)
  const updater = require('./update');
  updater.startAuto({
    log,
    enabled: (isWin && isSea && runningFromInstall) || updater.DRY_RUN,
    beforeInstall: (v) => {
      try { backup.backupNow('sebelum-update'); } catch (e) { log(`Backup sebelum update gagal: ${e.message}`); }
      db.audit(null, 'update.install', 'app', null, { version: v, by: 'otomatis' }, null);
    },
  });
  process.on('SIGINT', () => shutdown('Ctrl+C'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('uncaughtException', (e) => log(`ERROR tak terduga: ${e.stack || e.message}`));
  process.on('unhandledRejection', (e) => log(`ERROR tak terduga: ${e && e.stack ? e.stack : e}`));

  const host = net.serverHost();
  const firstRun = !db.q('SELECT 1 FROM users LIMIT 1').get();
  console.log(`
  ==============================================================
   SIPA Server ${VERSION} — BERJALAN
  ==============================================================
   Petugas (PC lain)  : ${net.staffUrl(host)}
   Form publik (HP)   : ${net.publicUrl(host)}
   Di komputer ini    : http://localhost:${net.PORT_STAFF}
   Data               : ${dataDir}
  --------------------------------------------------------------
   JANGAN TUTUP jendela ini selama jam kerja. Boleh di-minimize.
  ==============================================================
`);
  log(`SIPA ${VERSION} mulai. Data: ${dataDir}`);
  if (!flags.has('--startup') && !hidden) openBrowser(`http://localhost:${net.PORT_STAFF}${firstRun ? '/setup' : ''}`);
}

main().catch((e) => fatal(e.stack || e.message));
