// Ambil bahan build Windows ke vendor/ (dipakai build.mjs):
//   vendor/package/bin/node.exe  - Node versi terkunci untuk SEA
//   vendor/webview2/             - DLL WebView2 (NuGet Microsoft.Web.WebView2) untuk jendela aplikasi SIPA
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const NODE_VERSION = '22.23.5';
const WEBVIEW2_VERSION = '1.0.4402.50';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const vendor = path.join(root, 'vendor');
const pkgJson = path.join(vendor, 'package', 'package.json');
fs.mkdirSync(vendor, { recursive: true });

if (fs.existsSync(pkgJson) && JSON.parse(fs.readFileSync(pkgJson, 'utf8')).version === NODE_VERSION) {
  console.log(`vendor sudah berisi node.exe ${NODE_VERSION}`);
} else {
  fs.rmSync(path.join(vendor, 'package'), { recursive: true, force: true });
  const tgz = execSync(`npm pack node-win-x64@${NODE_VERSION} --silent`, { cwd: vendor, encoding: 'utf8' }).trim().split(/\r?\n/).pop();
  execSync(`tar xzf "${tgz}"`, { cwd: vendor, stdio: 'inherit' });
  fs.rmSync(path.join(vendor, tgz));
  console.log(`OK: vendor/package/bin/node.exe ${NODE_VERSION}`);
}

// WebView2: hanya 3 file yang dibutuhkan jendela aplikasi (WinForms, .NET Framework 4.6.2+)
const wv = path.join(vendor, 'webview2');
const marker = path.join(wv, 'VERSION');
if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim() === WEBVIEW2_VERSION) {
  console.log(`vendor sudah berisi WebView2 ${WEBVIEW2_VERSION}`);
} else {
  fs.rmSync(wv, { recursive: true, force: true });
  const tmp = path.join(vendor, 'webview2-pkg');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const url = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${WEBVIEW2_VERSION}/microsoft.web.webview2.${WEBVIEW2_VERSION}.nupkg`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Gagal mengunduh WebView2 (${res.status}): ${url}`);
  const nupkg = path.join(tmp, 'webview2.zip');
  fs.writeFileSync(nupkg, Buffer.from(await res.arrayBuffer()));
  // nupkg = zip. tar bawaan Windows (bsdtar) bisa membuka zip; di Linux/macOS pakai unzip.
  execSync(process.platform === 'win32' ? `"${path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')}" -xf webview2.zip` : 'unzip -q webview2.zip', { cwd: tmp, stdio: 'inherit' });
  fs.mkdirSync(wv, { recursive: true });
  for (const f of ['lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
    'runtimes/win-x64/native/WebView2Loader.dll']) {
    fs.copyFileSync(path.join(tmp, ...f.split('/')), path.join(wv, path.basename(f)));
  }
  fs.copyFileSync(path.join(tmp, 'LICENSE.txt'), path.join(wv, 'LICENSE.txt'));
  fs.writeFileSync(marker, WEBVIEW2_VERSION);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`OK: vendor/webview2 ${WEBVIEW2_VERSION}`);
}
