// Jalankan uji end-to-end dengan server DATA BERSIH, lalu matikan server.
//   npm test             -> server dari kode sumber (node src/main.js)
//   npm run test:exe     -> server dari dist/SIPA.exe --portable (Windows) / dist/sipa-linux
// Variabel: SIPA_PORT / SIPA_PUBLIC_PORT (bawaan 3100/3101, agar tidak bentrok dengan SIPA asli di 3000),
//           SIPA_BIN (path exe), SIPA_PYTHON (python yang punya playwright + openpyxl), KEEP_DATA=1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const isWin = process.platform === 'win32';
const port = process.env.SIPA_PORT || '3100';
const publicPort = process.env.SIPA_PUBLIC_PORT || '3101';
const useExe = process.argv.includes('--exe');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sipa-e2e-'));
const env = {
  ...process.env, SIPA_HOME: home, SIPA_DATA: path.join(home, 'data'),
  SIPA_BACKUP_DIR: path.join(home, 'backup'), SIPA_PORT: port, SIPA_PUBLIC_PORT: publicPort,
  // Update: rilis GitHub tiruan di e2e.py; installer tidak benar-benar dijalankan
  SIPA_UPDATE_PORT: String(Number(port) + 9), SIPA_UPDATE_API: `http://127.0.0.1:${Number(port) + 9}/latest`, SIPA_UPDATE_DRYRUN: '1',
  // jadwal update otomatis dipercepat untuk uji (aslinya 3 menit / 6 jam / 1 menit / 10 menit senggang)
  SIPA_UPDATE_FIRST_MS: '1000', SIPA_UPDATE_EVERY_MS: '3000', SIPA_UPDATE_TRY_MS: '1000', SIPA_UPDATE_IDLE_MS: '4000',
};

function serverCommand() {
  if (!useExe) return [process.execPath, [path.join(root, 'src', 'main.js'), '--startup']];
  const bin = process.env.SIPA_BIN || path.join(root, 'dist', isWin ? 'SIPA.exe' : 'sipa-linux');
  if (!fs.existsSync(bin)) throw new Error(`${bin} belum ada. Jalankan dulu: node build.mjs`);
  return [bin, ['--portable', '--startup']];
}

function pythonCommand() {
  if (process.env.SIPA_PYTHON) return process.env.SIPA_PYTHON;
  const venv = path.join(root, '.venv', isWin ? 'Scripts/python.exe' : 'bin/python');
  if (fs.existsSync(venv)) return venv;
  return isWin ? 'python' : 'python3';
}

function get(p, timeout = 1000) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout }, (res) => {
      let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Uji awal: port dipakai aplikasi lain -> SIPA harus menolak dengan pesan jelas, bukan "BERJALAN"
async function checkPortConflict(cmd, args) {
  const blocker = net.createServer((s) => { s.on('error', () => {}); s.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nno'); });
  await new Promise((r) => blocker.listen(Number(port), '127.0.0.1', r));
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'sipa-conflict-'));
  const p = spawn(cmd, args, { env: { ...env, SIPA_HOME: h, SIPA_DATA: path.join(h, 'data') }, windowsHide: true });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 40 && !/sudah dipakai|BERJALAN/.test(out); i++) await sleep(250);
  p.kill(); blocker.close();
  await sleep(500);
  fs.rmSync(h, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  const pass = out.includes(`Port ${port}`) && out.includes('sudah dipakai') && !out.includes('BERJALAN');
  console.log(`  ${pass ? '✓' : '✗'} port bentrok -> pesan "sudah dipakai", server tidak jalan`);
  if (!pass) console.log(out);
  return pass;
}

// Uji awal: pemilihan port installer (src/config.js), dengan port "terpakai" disimulasikan
function checkPortChoice() {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'sipa-ports-'));
  const script = `
    const fs = require('node:fs'), path = require('node:path');
    const busy = new Set(JSON.parse(process.env.BUSY));
    const cfg = () => { delete require.cache[require.resolve('./src/config')]; return require('./src/config'); };
    (async () => {
      const out = {};
      out.fresh = await cfg().choosePorts(async (p) => !busy.has(p));
      out.saved = cfg().resolvePorts();
      out.keep = await cfg().choosePorts(async () => false);
      fs.rmSync(cfg().configFile); fs.writeFileSync(path.join(cfg().dataDir, 'sipa.db'), '');
      out.legacy = await cfg().choosePorts(async (p) => !busy.has(p));
      fs.rmSync(cfg().configFile);
      cfg().ensureLegacyConfig(); out.silent = cfg().resolvePorts();
      console.log(JSON.stringify(out));
    })().catch((e) => { console.log('ERR ' + e.message); });`;
  const e = { ...process.env, SIPA_HOME: h, BUSY: JSON.stringify([7420, 7421]) };
  delete e.SIPA_PORT; delete e.SIPA_PUBLIC_PORT; delete e.SIPA_DATA;
  const r = spawnSync(process.execPath, ['-e', script], { cwd: root, env: e, encoding: 'utf8' });
  fs.rmSync(h, { recursive: true, force: true });
  let o = null;
  try { o = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* gagal */ }
  const checks = [
    ['bawaan 7420 terpakai -> pilih 7430/7431', o && o.fresh.staff === 7430 && o.fresh.public === 7431],
    ['pilihan disimpan di config.json', o && o.saved.staff === 7430],
    ['config.json yang ada tidak diganti', o && o.keep.staff === 7430],
    ['instalasi lama (ada data) tetap 3000/3001', o && o.legacy.staff === 3000 && o.legacy.public === 3001],
    ['update senyap tanpa config -> 3000/3001', o && o.silent.staff === 3000],
  ];
  for (const [n, ok] of checks) console.log(`  ${ok ? '✓' : '✗'} ${n}`);
  if (!o) console.log(r.stdout, r.stderr);
  return checks.every(([, ok]) => ok);
}

async function main() {
  if (await get('/_sipa/ping')) {
    console.error(`Port ${port} sudah dipakai. Matikan server itu atau pakai SIPA_PORT lain.`);
    return 2;
  }
  const [cmd, args] = serverCommand();
  console.log(`Server uji: ${cmd} ${args.join(' ')}\nData uji  : ${home}\nPort      : ${port} / ${publicPort}`);
  console.log('\n[0] Port bentrok');
  const conflictOk = await checkPortConflict(cmd, args);
  console.log('\n[0b] Pilih port saat instalasi');
  const portsOk = checkPortChoice();
  const logFile = path.join(home, 'server-output.log');
  const out = fs.openSync(logFile, 'a');
  const srv = spawn(cmd, args, { env, cwd: root, stdio: ['ignore', out, out], windowsHide: true });
  let exited = null;
  srv.on('exit', (code) => { exited = code; });

  let up = false;
  for (let i = 0; i < 60 && exited === null; i++) {
    const r = await get('/_sipa/ping');
    if (r && r.status === 200) { up = true; break; }
    await sleep(500);
  }
  let code = 1;
  if (!up) {
    console.error('Server uji tidak menyala. Isi log:\n' + fs.readFileSync(logFile, 'utf8'));
  } else {
    const py = spawn(pythonCommand(), [path.join(root, 'tests', 'e2e.py')], {
      env: { ...env, PYTHONIOENCODING: 'utf-8' }, cwd: root, stdio: 'inherit',
    });
    code = await new Promise((resolve) => py.on('exit', (c) => resolve(c ?? 1)));
    if (!conflictOk || !portsOk) code = code || 1;
  }

  // Matikan server dengan cara resmi (kunci instance.key), cadangan: kill
  if (exited === null) {
    let key = '';
    try { key = fs.readFileSync(path.join(env.SIPA_DATA, 'instance.key'), 'utf8').trim(); } catch { /* tidak ada */ }
    await new Promise((resolve) => {
      const body = JSON.stringify({ key });
      const req = http.request({ host: '127.0.0.1', port, path: '/_sipa/shutdown', method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
      (res) => { res.resume(); res.on('end', resolve); });
      req.on('error', resolve); req.end(body);
    });
    for (let i = 0; i < 20 && exited === null; i++) await sleep(250);
    if (exited === null) srv.kill();
  }
  fs.closeSync(out);
  if (process.env.KEEP_DATA) console.log(`Data uji disimpan: ${home}`);
  else { await sleep(300); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
  return code;
}

main().then((c) => process.exit(c), (e) => { console.error(e.message); process.exit(1); });
