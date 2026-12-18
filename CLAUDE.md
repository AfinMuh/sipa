# SIPA — panduan untuk Claude Code

SIPA = aplikasi pencatatan & penomoran resmi untuk satu kantor, jalan di LAN tanpa internet,
dikirim sebagai satu file `SIPA.exe` (installer + server + jendela aplikasi). Spesifikasi lengkap: `docs/PRD.md`.

Di PC master admin memakai jendela aplikasi `SIPA-UI.exe` (`ui/SipaApp.cs`, WinForms + WebView2) yang menyalakan
`SIPA.exe --serve` di latar tanpa konsol. PC/HP lain mengakses lewat URL. Menutup jendela menampilkan dialog:
tutup jendela saja (server tetap jalan) atau matikan server juga.

## Perintah

```
npm install
npm run vendor                      # node.exe Windows 22.23.5 + DLL WebView2 -> vendor/
npm run build                       # -> dist/SIPA.exe (+ SIPA-UI.exe di dalamnya; build Linux: tanpa jendela + dist/sipa-linux)
npm test                            # E2E: server dari kode sumber, data bersih, port 3100/3101 (+ uji pilih port)
npm run test:exe                    # E2E yang sama terhadap dist/SIPA.exe --portable (atau sipa-linux)
```

Sekali saja untuk uji: `python -m venv .venv` lalu `.venv` dipasangi `playwright openpyxl` +
`python -m playwright install chromium` (`tests/run.mjs` otomatis memakai `.venv` bila ada, atau `SIPA_PYTHON`).

Jalankan dari kode tanpa build: `SIPA_HOME=/tmp/sipa node src/main.js --startup`.
Port bawaan 7420/7421 (`src/config.js`: env > `data\config.json` > bawaan; installer memilih pasangan kosong). Uji memakai 3100/3101.

## Aturan wajib

- Node **22.23.5** persis untuk blob SEA. Di Windows `build.mjs` memakai `vendor/.../node.exe` itu sendiri (Node host bebas); di Linux/macOS Node host harus 22.23.5, `build.mjs` berhenti kalau beda.
- `ui/SipaApp.cs` harus bahasa **C# 5** (dikompilasi `csc.exe` bawaan .NET Framework 4.x): tanpa `$""`, `?.`, `nameof`, member `=>`.
- `SIPA.exe --serve` tidak boleh punya efek samping instalasi; ia dijalankan oleh `SIPA-UI.exe` dari mana saja.
- Database pakai `node:sqlite` bawaan. **Jangan** tambah modul native (better-sqlite3, sharp, dll.) atau framework (Express, React). Dependensi runtime baru hanya JS murni.
- Query selalu lewat `db.q(sql)`: ia meng-cache statement dan mengubah `undefined`→`null`, boolean→`0/1` (node:sqlite menolak keduanya).
- Semua penulisan yang mengambil nomor atau mengubah status di dalam `db.tx(() => …)` (`BEGIN IMMEDIATE`). Ini yang menjamin nomor tidak dobel.
- Data salah = status `batal` dengan alasan; nomor tetap terpakai. **Hapus** hanya oleh admin utama (`users.is_owner`, tepat satu): baris dipindah utuh ke `records_trash` + alasan (`F.deleteRecord`), bisa dipulihkan (`/sampah`); penghitung nomor tidak dimundurkan.
- Status hanya maju: `baru → menunggu | tercatat | ditolak`, `menunggu → tercatat | ditolak`, `tercatat → batal`. Form ber-persetujuan: nomor resmi keluar saat **disetujui** (`approval.approve`), bukan saat disimpan.
- Setiap aksi yang mengubah data menulis `db.audit(userId, action, entity, id, detail, ip)`.
- Teks ke pengguna dalam Bahasa Indonesia sederhana; pesan error bilang langkah berikutnya.
- CSP melarang script inline: JS klien hanya di `ui.JS` (`/assets/app.js`). Data ke JS klien lewat `<script type="application/json">`.
- Semua output HTML lewat `esc()`.
- Halaman port petugas otomatis lewat middleware login; batasi peran dengan `need(c, 'operator' | 'admin')`.
- Operator hanya **mengisi** form yang dibagikan ke dia (`forms.distrib_json`, NULL = semua operator): cek `needUse(c, form)` / `needSee`, daftar data lewat `F.allowedFormIds(user)`. Laporan, rekap & detail form: `needReports(c)` (admin + viewer).
- Port publik hanya boleh melayani daftar form & halaman isi form. Jangan pernah menambah rute admin di `routes-public.js`.
- Waktu disimpan string lokal `YYYY-MM-DD HH:MM:SS` (`util.now()`), jangan ISO/UTC.
- Fitur baru = tambah skenario di `tests/e2e.py` sebelum dianggap selesai.

## Peta kode

| File | Isi |
|---|---|
| `src/main.js` | Titik masuk: mode installer / `--serve` (tersembunyi) / `--portable`, error fatal |
| `ui/SipaApp.cs` | `SIPA-UI.exe`: jendela aplikasi PC master (WebView2), menyalakan server, dialog error |
| `src/install.js` | Instalasi Windows (PowerShell, 1x UAC untuk firewall), update, uninstall |
| `src/db.js` | Skema, `q()`, `tx()`, settings, `audit()` |
| `src/forms.js` | Domain: form, validasi, penomoran, pencatatan, kotak masuk, rekap, export |
| `src/routes-admin.js` | Semua halaman petugas (kecuali chat) |
| `src/chat.js`, `src/routes-chat.js` | Chat antar petugas: domain (ruang all/dm/group, belum dibaca) & halaman |
| `src/config.js` | Folder data/aplikasi & port (config.json, pilih port kosong saat instalasi) |
| `src/update.js`, `src/routes-update.js` | Update otomatis dari GitHub Releases (`AfinMuh/sipa`): cek, unduh + SHA-256, pasang senyap `--update` saat senggang |
| `.github/workflows/build.yml` | CI Windows: build + uji E2E; tag `v*` → Release berisi `SIPA.exe` |
| `src/approval.js`, `src/routes-approval.js` | Persetujuan: siapa boleh menyetujui (penyetuju form / delegasi berlaku), setujui/tolak, delegasi |
| `src/report.js`, `src/routes-report.js` | Laporan per form per periode (tren, status, petugas, penyetuju, sebaran jawaban) + export Excel |
| `src/addons.js` | Registri add-on (edisi `open` = semua tersedia; nanti dicek lisensi), nyala/mati di Pengaturan → Add-on |
| `src/quotes.js`, `src/routes-quote.js`, `src/quote-print.js` | Add-on Penawaran: penanda tangan (level), format surat (kop, isi `{{kode}}`, isian, tabel harga + pajak, penutup, catatan kaki), terbit bernomor, ubah, batal, cetak A4 |
| `src/charts.js` | Grafik SVG/HTML buatan sendiri (palet tervalidasi, tooltip `data-tip`, tabel data) |
| `src/printtext.js` | Teks cetak yang bisa diubah (per form → bawaan kantor → bawaan SIPA) |
| `src/routes-public.js` | Form publik |
| `src/http.js` | Router, cookie, body, CSRF, header keamanan |
| `src/ui.js` | CSS, JS klien (form builder, chat), layout, `renderFields()`, tampilan aplikasi (`THEMES`, `THEME_CSS`, `themePicker`), menu akun + dialog keluar |
| `src/print.js` | Poster QR A4, bukti pencatatan (tulisan dari `printtext.js`) |
| `src/xlsx.js` | Penulis .xlsx tanpa dependensi |
| `src/backup.js` | Backup harian/manual, restore |
| `src/auth.js` | scrypt, sesi, peran, batas login |

## Status

- v0.1.0-pilot: semua fitur PRD selesai, 50/50 uji E2E lulus di Linux.
- 16 Des 2026, Windows 11 asli: `npm run test:exe` lulus 53/53; instal → update → uninstall berhasil. Rincian temuan & perbaikan di `docs/PRD.md` (Status pengujian).
- 16 Des 2026: jendela aplikasi `SIPA-UI.exe` + server tanpa konsol + tombol Pengaturan → Matikan server; diuji di Windows 11 (55/55).
- 16 Des 2026: chat petugas (DM, grup, Semua Petugas), teks cetak bisa diubah, dialog konfirmasi saat menutup jendela; 83/83 (sumber & exe).
- Di uji Playwright jangan pakai `wait_for_function`/`evaluate` string untuk menunggu: CSP halaman melarang eval. Pakai loop Python + locator.
- Versi di `package.json` dan `src/util.js` harus sama (build berhenti kalau beda). Rilis = tag `vX.Y.Z` (lihat README → Rilis).
- Uji update memakai rilis GitHub tiruan di `e2e.py` + `SIPA_UPDATE_API`/`SIPA_UPDATE_DRYRUN=1` (diset `tests/run.mjs`).
- 18 Des 2026 (v0.4.0): laporan & grafik per form, tampilan baru (ikon menu, top bar, kartu KPI), form ber-persetujuan + delegasi; 128/128.
- 18 Des 2026 (v0.5.0): add-on **Penawaran** (edisi open); 165/165. Surat menyimpan salinan teks format (`snapshot_json`), gambar kop/ttd diambil langsung dari format/penanda tangan. Urutan ttd: level terendah kanan atas → kiri atas → kanan bawah → kiri bawah; ganjil = tertinggi di tengah bawah (`quotes.signerRows`).
- 18 Des 2026 (v0.6.0): menu akun di pojok kanan atas (Keluar lewat dialog konfirmasi) + **Tampilan aplikasi**: standar / gelap / kaca / neon / bento. Bawaan kantor `settings.app_theme` (juga halaman masuk & form publik), per akun `users.theme` (kosong = ikuti kantor). Warna komponen wajib lewat token CSS (`--card`, `--field`, `--sunk`, ...); gaya = `body.theme-x` di `@media screen` (cetak selalu standar). 188/188.
- 18 Des 2026 (v0.7.0): distribusi form ke operator, halaman kartu **Catat Data** (`/catat`), panel **panduan per form** (`forms.guide_text`, format `# - 1. ! **`), admin utama + Data Terhapus, form contoh (`templates.SAMPLE`, dibuat sekali saat setup, `is_sample`); 223/223.
- Rute add-on wajib diawali `addons.require('<key>')` (404 bila mati).
- Database lama otomatis dimigrasi (`db.migrate()` membangun ulang tabel `records` untuk status `menunggu`).
- Tampilan aplikasi tidak menyebut GitHub (akan ada landing page sendiri); URL hanya di `update.js`.
- **Belum teruji:** Windows 10, auto-start setelah restart, akses dari PC/HP lain, antivirus.
- Uji installer jangan dari dalam aplikasi Claude desktop: tulisan ke `%LOCALAPPDATA%` dialihkan ke folder virtual MSIX. Pakai Terminal biasa.
- Di Windows, proses anak Node mati saat Node keluar (job object libuv). Proses yang harus hidup lebih lama → jalankan lewat `Start-Process` dari PowerShell (lihat `uninstall()`).

## Tugas berikutnya

1. Sisa checklist Windows di `docs/PRD.md`: Windows 10, restart/auto-start, akses dari PC & HP lain, antivirus.
2. Pantau CI GitHub Actions (`build.yml`) dan uji update sungguhan dari rilis v0.2.0 → rilis berikutnya.
3. Lisensi offline (Fase 2 di PRD): payload bertanda tangan Ed25519, Machine ID 2-dari-3, lisensi habis = read-only, CLI pembuat lisensi.
