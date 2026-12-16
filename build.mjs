// Build SIPA jadi satu file executable (Node Single Executable Application)
//   node build.mjs          -> dist/SIPA.exe (Windows) + dist/sipa-linux (untuk uji)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import * as ResEdit from 'resedit';

const require = createRequire(import.meta.url);
const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const { VERSION } = require('./src/util.js');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (PKG_VERSION !== VERSION) throw new Error(`Versi package.json (${PKG_VERSION}) beda dengan src/util.js VERSION (${VERSION}). Samakan dulu.`);
const WIN_NODE = path.join(root, 'vendor', 'package', 'bin', 'node.exe');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

// 1) Satukan semua kode jadi 1 file
await esbuild.build({
  entryPoints: [path.join(root, 'src', 'main.js')],
  bundle: true, platform: 'node', target: 'node22', format: 'cjs',
  outfile: path.join(dist, 'sipa.cjs'), legalComments: 'none', logLevel: 'warning',
});

// 1b) Jendela aplikasi SIPA-UI.exe (C# + WebView2), dikompilasi csc.exe bawaan .NET Framework 4.x Windows.
//     Dibundel sebagai aset SEA; installer mengekstraknya ke samping SIPA.exe.
const WV = path.join(root, 'vendor', 'webview2');
const UI_DLLS = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'];
const CSC = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
let uiAssets = null;
if (process.platform === 'win32' && fs.existsSync(CSC) && UI_DLLS.every((f) => fs.existsSync(path.join(WV, f)))) {
  const uiOut = path.join(dist, 'SIPA-UI.exe');
  execFileSync(CSC, ['-nologo', '-target:winexe', '-platform:x64', '-optimize+',
    `-win32icon:${path.join(root, 'assets', 'sipa.ico')}`, `-out:${uiOut}`,
    `-r:${path.join(WV, 'Microsoft.Web.WebView2.Core.dll')}`, `-r:${path.join(WV, 'Microsoft.Web.WebView2.WinForms.dll')}`,
    '-r:System.Windows.Forms.dll', '-r:System.Drawing.dll', '-r:System.Core.dll',
    path.join(root, 'ui', 'SipaApp.cs')], { stdio: 'inherit' });
  uiAssets = { 'SIPA-UI.exe': uiOut };
  for (const f of UI_DLLS) uiAssets[f] = path.join(WV, f);
} else {
  console.warn('PERINGATAN: SIPA-UI.exe tidak dibuat (perlu Windows + csc.exe + `npm run vendor`). ' +
    'SIPA.exe tetap jalan, tapi tanpa jendela aplikasi (memakai browser).');
}

// 2) Blob SEA (versi Node pembuat = versi node.exe Windows)
if (!fs.existsSync(WIN_NODE)) {
  throw new Error('vendor/package/bin/node.exe belum ada. Jalankan: npm run vendor');
}
const winVersion = JSON.parse(fs.readFileSync(path.join(root, 'vendor', 'package', 'package.json'), 'utf8')).version;
// Di Windows, node.exe vendor sendiri yang membuat blob -> versi pasti sama, Node host bebas.
// Di Linux/macOS, Node host harus versi yang sama persis.
const IS_WIN = process.platform === 'win32';
const seaNode = IS_WIN ? WIN_NODE : process.execPath;
if (!IS_WIN && `v${winVersion}` !== process.version) {
  throw new Error(`Versi Node build (${process.version}) harus sama dengan node.exe Windows (v${winVersion}).`);
}
fs.writeFileSync(path.join(dist, 'sea.json'), JSON.stringify({
  main: path.join(dist, 'sipa.cjs'), output: path.join(dist, 'sipa.blob'),
  disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false,
  ...(uiAssets ? { assets: uiAssets } : {}),
}));
execFileSync(seaNode, ['--experimental-sea-config', path.join(dist, 'sea.json')], { stdio: 'inherit' });

const postject = path.join(root, 'node_modules', 'postject', 'dist', 'cli.js');
const inject = (target, extra = []) => execFileSync(process.execPath,
  [postject, target, 'NODE_SEA_BLOB', path.join(dist, 'sipa.blob'), '--sentinel-fuse', FUSE, ...extra], { stdio: 'inherit' });

// 3) Windows: suntik blob ke node.exe asli, lalu ganti ikon & info versi (tanda tangan Node dilepas)
const winOut = path.join(dist, 'SIPA.exe');
fs.copyFileSync(WIN_NODE, winOut);
inject(winOut);
const exe = ResEdit.NtExecutable.from(fs.readFileSync(winOut), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'assets', 'sipa.ico')));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map((i) => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
const [a, b, c] = VERSION.split(/[.-]/).map((x) => Number(x) || 0);
vi.setFileVersion(a, b, c, 0, 1033);
vi.setProductVersion(a, b, c, 0, 1033);
vi.setStringValues({ lang: 1033, codepage: 1200 }, {
  FileDescription: 'SIPA Server - Sistem Pencatatan', ProductName: 'SIPA', CompanyName: 'SIPA',
  InternalName: 'SIPA', OriginalFilename: 'SIPA.exe', LegalCopyright: `SIPA ${new Date().getFullYear()}`,
  FileVersion: VERSION, ProductVersion: VERSION,
});
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(winOut, Buffer.from(exe.generate()));

// 4) Linux: untuk uji otomatis di mesin build (di Windows, uji langsung pakai SIPA.exe --portable)
const linOut = IS_WIN ? null : path.join(dist, 'sipa-linux');
if (linOut) {
  fs.copyFileSync(process.execPath, linOut);
  fs.chmodSync(linOut, 0o755);
  inject(linOut);
}

for (const f of ['sipa.blob', 'sea.json']) fs.rmSync(path.join(dist, f));
const mb = (p) => (fs.statSync(p).size / 1048576).toFixed(1) + ' MB';
console.log(`\nSelesai: ${winOut} (${mb(winOut)})` + (linOut ? `, ${linOut} (${mb(linOut)})` : ''));
