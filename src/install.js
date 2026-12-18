'use strict';
// Instalasi otomatis di Windows: SIPA.exe yang diunduh = installer sekaligus aplikasi
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const PS_FLAGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`; // string PowerShell bertanda kutip tunggal

function writePs1(file, body) {
  // BOM UTF-8 agar PowerShell 5.1 membaca path ber-karakter non-ASCII dengan benar
  fs.writeFileSync(file, '﻿' + body.replace(/\n/g, '\r\n'), 'utf8');
}

function runPs1(file) {
  return spawnSync('powershell.exe', [...PS_FLAGS, '-File', file], { stdio: 'inherit', windowsHide: true }).status === 0;
}

// Satu kali prompt UAC untuk semua langkah yang butuh admin
function runElevated(file) {
  const cmd = `try { Start-Process -FilePath powershell.exe -Verb RunAs -Wait -WindowStyle Hidden ` +
    `-ArgumentList ${psq(`-NoProfile -ExecutionPolicy Bypass -File "${file}"`)}; exit 0 } catch { exit 1 }`;
  return spawnSync('powershell.exe', [...PS_FLAGS, '-Command', cmd], { stdio: 'inherit' }).status === 0;
}

function ping(port, timeout = 1200) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/_sipa/ping', timeout }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => { try { resolve(JSON.parse(b).app === 'SIPA'); } catch { resolve(false); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

function postShutdown(port, key) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ key });
    const req = http.request({ host: '127.0.0.1', port, path: '/_sipa/shutdown', method: 'POST', timeout: 2000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.end(body);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// File jendela aplikasi (SIPA-UI.exe + WebView2) yang dibundel di dalam SIPA.exe (aset SEA)
const UI_FILES = ['SIPA-UI.exe', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'];

function seaAsset(name) {
  try {
    const sea = require('node:sea');
    return sea.isSea() ? Buffer.from(sea.getAsset(name)) : null;
  } catch { return null; }
}

// Tutup jendela aplikasi SIPA yang terbuka (filenya terkunci selama berjalan)
function closeUi() {
  spawnSync('taskkill.exe', ['/IM', 'SIPA-UI.exe', '/F'], { stdio: 'ignore', windowsHide: true });
}

async function extractUi(installDir) {
  const files = UI_FILES.map((f) => [f, seaAsset(f)]);
  if (files.some(([, b]) => !b)) return false; // build tanpa jendela aplikasi
  for (const [f, buf] of files) {
    const dst = path.join(installDir, f);
    for (let i = 0; i < 10; i++) {
      try { fs.writeFileSync(dst, buf); break; } catch (e) { if (i === 9) throw e; await sleep(700); }
    }
  }
  return true;
}

async function stopRunning(port, dataDir) {
  if (!(await ping(port))) return true;
  console.log('  • Menghentikan SIPA yang sedang berjalan (untuk update)...');
  let key = '';
  try { key = fs.readFileSync(path.join(dataDir, 'instance.key'), 'utf8').trim(); } catch { /* tidak ada */ }
  await postShutdown(port, key);
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    if (!(await ping(port, 500))) { await sleep(800); return true; }
  }
  return false;
}

// SIPA lama bisa berjalan di port lain (config.json baru / versi lama): hentikan lewat port yang ia catat,
// lalu bila exe terpasang masih dipakai proses lain, hentikan proses itu (pilihan terakhir).
async function stopAll(ports, dataDir, installedExe) {
  let recorded = 0;
  try { recorded = Number(fs.readFileSync(path.join(dataDir, 'instance.port'), 'utf8').trim()) || 0; } catch { /* versi lama */ }
  for (const p of [...new Set([recorded, ports[0], 3000].filter(Boolean))]) {
    if (!(await stopRunning(p, dataDir))) return false;
  }
  const ps = `Get-CimInstance Win32_Process -Filter "Name='SIPA.exe'" | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.ExecutablePath -eq ${psq(installedExe)} } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', windowsHide: true });
  return true;
}

async function copyWithRetry(src, dst) {
  for (let i = 0; i < 10; i++) {
    try { fs.copyFileSync(src, dst); return; } catch (e) {
      if (i === 9) throw e;
      await sleep(700);
    }
  }
}

function shortcutsScript(exe, dir, startupArgs = '--startup') {
  return `$ErrorActionPreference = 'Stop'
$ws = New-Object -ComObject WScript.Shell
function Make($folder, $arguments, $style) {
  $s = $ws.CreateShortcut((Join-Path $folder 'SIPA.lnk'))
  $s.TargetPath = ${psq(exe)}
  $s.WorkingDirectory = ${psq(dir)}
  $s.Arguments = $arguments
  $s.WindowStyle = $style
  $s.IconLocation = ${psq(exe + ',0')}
  $s.Description = 'SIPA Server - Sistem Pencatatan'
  $s.Save()
}
Make ([Environment]::GetFolderPath('Desktop')) '' 1
Make ([Environment]::GetFolderPath('Programs')) '' 1
Make ([Environment]::GetFolderPath('Startup')) '${startupArgs}' 7
`;
}

// Nilai AC (detik) setelan sleep sekarang. Output powercfg dilokalkan, jadi ambil angka heksa:
// urutannya Minimum, Maksimum, Increment, AC, DC -> AC = kedua dari belakang.
const POWER_SAVE = `function Get-AcValue($sub) {
  $m = [regex]::Matches((powercfg /query SCHEME_CURRENT SUB_SLEEP $sub 2>$null | Out-String), '0x[0-9a-fA-F]{8}')
  if ($m.Count -ge 2) { return [Convert]::ToInt64($m[$m.Count - 2].Value, 16) } else { return $null } }
`;

function adminScript(exe, ports, marker, powerFile) {
  return `${POWER_SAVE}
# Simpan setelan sleep asli sekali saja (instal pertama), agar uninstall bisa mengembalikannya
if (-not (Test-Path -LiteralPath ${psq(powerFile)})) {
  $st = Get-AcValue STANDBYIDLE; $hb = Get-AcValue HIBERNATEIDLE
  Set-Content -LiteralPath ${psq(powerFile)} -Value "STANDBYIDLE=$st\`r\`nHIBERNATEIDLE=$hb" -Encoding ASCII
}
netsh advfirewall firewall delete rule name="SIPA" | Out-Null
netsh advfirewall firewall delete rule name="SIPA (aplikasi)" | Out-Null
netsh advfirewall firewall add rule name="SIPA" dir=in action=allow protocol=TCP localport=${ports.join(',')} profile=any | Out-Null
netsh advfirewall firewall add rule name="SIPA (aplikasi)" dir=in action=allow program="${exe}" enable=yes profile=any | Out-Null
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
Set-Content -LiteralPath ${psq(marker)} -Value 'ok' -Encoding ASCII
`;
}

const uiRunning = () => /SIPA-UI\.exe/i.test(spawnSync('tasklist.exe', ['/FI', 'IMAGENAME eq SIPA-UI.exe', '/FO', 'CSV', '/NH'],
  { encoding: 'utf8', windowsHide: true }).stdout || '');

// silent (SIPA.exe --update dari update otomatis): tanpa UAC (firewall & setelan sleep sudah diatur saat instalasi pertama,
// path exe tetap sama), lalu nyalakan lagi: jendela dibuka lagi bila tadi terbuka, kalau tidak hanya server.
async function install({ installDir, installedExe, dataDir, ports, silent = false }) {
  console.log('\n  ==============================================');
  console.log('   SIPA — Instalasi');
  console.log('  ==============================================\n');
  fs.mkdirSync(installDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });

  const stopped = await stopAll(ports, dataDir, installedExe);
  if (!stopped) throw new Error('SIPA lama masih berjalan. Tutup jendela "SIPA Server" lalu jalankan installer lagi.');

  const reopenUi = silent && uiRunning();
  closeUi();
  console.log('  • Menyalin aplikasi...');
  await copyWithRetry(process.execPath, installedExe);
  const uiExe = path.join(installDir, 'SIPA-UI.exe');
  const hasUi = await extractUi(installDir);

  console.log('  • Membuat shortcut Desktop, Start Menu, dan menyala otomatis...');
  const sc = path.join(dataDir, 'install-shortcut.ps1');
  // Shortcut membuka jendela aplikasi; saat login Windows hanya server yang dinyalakan (tanpa jendela)
  writePs1(sc, hasUi ? shortcutsScript(uiExe, installDir, '--server') : shortcutsScript(installedExe, installDir));
  if (!runPs1(sc)) console.log('    ! Shortcut gagal dibuat. Jalankan SIPA dari: ' + installedExe);
  fs.rmSync(sc, { force: true });

  if (silent) {
    if (hasUi) spawn(uiExe, reopenUi ? [] : ['--server'], { detached: true, stdio: 'ignore', cwd: installDir }).unref();
    else spawn(installedExe, ['--serve'], { detached: true, stdio: 'ignore', cwd: installDir, windowsHide: true }).unref();
    return { firewall: null, silent: true };
  }

  console.log('  • Membuka akses jaringan (Windows Firewall).');
  console.log('    >> Akan muncul pertanyaan izin Windows. Pilih "Yes / Ya". <<');
  const marker = path.join(dataDir, 'firewall.ok');
  fs.rmSync(marker, { force: true });
  const ad = path.join(dataDir, 'install-admin.ps1');
  writePs1(ad, adminScript(installedExe, ports, marker, path.join(dataDir, 'power-asli.txt')));
  runElevated(ad);
  fs.rmSync(ad, { force: true });
  const fwOk = fs.existsSync(marker);
  console.log(fwOk
    ? '    ✓ Firewall dibuka, mode sleep dimatikan (saat dicolok listrik).'
    : '    ! Izin ditolak. PC lain belum bisa mengakses. Jalankan file installer ini lagi dan pilih "Yes".');

  console.log('\n  ✓ Instalasi selesai. Membuka SIPA...\n');
  spawn(hasUi ? uiExe : installedExe, [], { detached: true, stdio: 'ignore', cwd: installDir }).unref();
  return { firewall: fwOk };
}

function uninstallAdminScript(powerFile) {
  return `netsh advfirewall firewall delete rule name="SIPA" | Out-Null
netsh advfirewall firewall delete rule name="SIPA (aplikasi)" | Out-Null
if (Test-Path -LiteralPath ${psq(powerFile)}) {
  foreach ($line in Get-Content -LiteralPath ${psq(powerFile)}) {
    $k, $v = $line -split '=', 2
    if ($k -in @('STANDBYIDLE', 'HIBERNATEIDLE') -and $v -match '^\d+$') { powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP $k $v }
  }
  powercfg /setactive SCHEME_CURRENT
  Remove-Item -LiteralPath ${psq(powerFile)}
}
`;
}

async function uninstall({ installedExe, dataDir, ports }) {
  console.log('\n  Menghapus SIPA dari komputer ini (data TIDAK dihapus)...');
  closeUi();
  if (!(await stopAll(ports, dataDir, installedExe))) {
    console.log('  ! SIPA masih berjalan. Tutup jendela "SIPA Server" lalu jalankan uninstall lagi.');
    return false;
  }
  const sc = path.join(dataDir, 'uninstall.ps1');
  writePs1(sc, `foreach ($f in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Startup'))) {
  Remove-Item -LiteralPath (Join-Path $f 'SIPA.lnk') -ErrorAction SilentlyContinue }
`);
  runPs1(sc);
  console.log('  • Menutup akses firewall & mengembalikan setelan sleep.');
  console.log('    >> Akan muncul pertanyaan izin Windows. Pilih "Yes / Ya". <<');
  writePs1(sc, uninstallAdminScript(path.join(dataDir, 'power-asli.txt')));
  const fwOk = runElevated(sc) && !fs.existsSync(path.join(dataDir, 'power-asli.txt'));
  fs.rmSync(sc, { force: true });
  if (!fwOk) console.log('    ! Izin ditolak / belum lengkap. Jalankan uninstall lagi dan pilih "Yes".');

  // Hapus aplikasinya. Exe yang menjalankan uninstall ini terkunci sampai jendelanya ditutup,
  // jadi serahkan ke PowerShell tersembunyi yang mencoba ulang tiap 2 detik (maks. 15 menit).
  // Catatan Windows: anak proses Node ikut dimatikan saat Node keluar (job object libuv), dan
  // PowerShell "detached" tanpa konsol tidak berjalan. Maka anak menjalankan CUCU lewat Start-Process:
  // cucu otomatis lepas dari job tersebut (diuji 16 Des 2026).
  const appDir = path.dirname(installedExe);
  if (path.resolve(process.execPath).toLowerCase() === installedExe.toLowerCase()) {
    const loop = `for ($i = 0; $i -lt 450; $i++) { Remove-Item -LiteralPath ${psq(appDir)} -Recurse -Force -ErrorAction SilentlyContinue; ` +
      `if (-not (Test-Path -LiteralPath ${psq(appDir)})) { break }; Start-Sleep 2 }`;
    const enc = Buffer.from(loop, 'utf16le').toString('base64');
    spawnSync('powershell.exe', [...PS_FLAGS, '-Command', `Start-Process -FilePath powershell.exe -WindowStyle Hidden ` +
      `-ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${enc}'`],
    { stdio: 'ignore', windowsHide: true });
  } else {
    try { fs.rmSync(appDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* abaikan */ }
  }
  console.log(`  ✓ Selesai. Aplikasi terhapus setelah jendela ini ditutup. Data & backup tetap ada di: ${dataDir}`);
  return fwOk;
}

module.exports = { install, uninstall, extractUi, UI_FILES, ping, stopRunning, shortcutsScript, adminScript, uninstallAdminScript };
