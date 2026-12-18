# SIPA

Aplikasi pencatatan & penomoran untuk satu kantor, berjalan di jaringan lokal (LAN), tanpa internet.
Satu file `SIPA.exe`: installer, server, dan jendela aplikasi.

## Download

**[⬇ Download SIPA.exe versi terbaru](https://github.com/AfinMuh/sipa/releases/latest/download/SIPA.exe)**
· semua versi & catatan rilis: [Releases](https://github.com/AfinMuh/sipa/releases)

Setiap rilis menyertakan `SHA256SUMS.txt`. Cek file unduhan (PowerShell): `Get-FileHash .\SIPA.exe`.
Butuh Windows 10/11 64-bit. Komputer lain cukup memakai browser.

## Cara pakai (di kantor)

1. Salin `SIPA.exe` ke komputer server (PC A), dobel-klik.
2. Windows akan menampilkan **"Windows protected your PC"** (exe belum ditandatangani) → klik **More info → Run anyway**.
3. Jendela instalasi berjalan sendiri. Saat muncul pertanyaan izin Windows (UAC) → **Yes**.
   Ini untuk membuka firewall agar PC lain bisa mengakses.
4. Jendela **SIPA** terbuka sendiri → isi **Setup** (nama kantor + akun admin). Selanjutnya buka SIPA dari ikon **SIPA** di Desktop.
   Saat jendela SIPA ditutup muncul pertanyaan: **Ya** = tutup jendela saja (server tetap jalan, PC lain tetap bisa mengakses),
   **Tidak** = matikan server juga. Server juga bisa dimatikan dari **Pengaturan → Matikan server**.
5. PC B/C/D: buka browser, ketik alamat di menu **Cara Akses** (mis. `http://192.168.1.10:7420`).

Yang dilakukan instalasi otomatis:
- Salin ke `%LOCALAPPDATA%\SIPA\app\SIPA.exe`
- Jendela aplikasi SIPA (`SIPA-UI.exe`, memakai Microsoft Edge WebView2 bawaan Windows)
- Shortcut Desktop + Start Menu + server menyala otomatis (tanpa jendela) saat login Windows
- Firewall: buka port 7420 (petugas) & 7421 (form publik). Bila port itu dipakai aplikasi lain, installer memilih pasangan lain yang kosong (7430/7431, …) dan mencatatnya di `data\config.json`
- Matikan sleep saat dicolok listrik

Data: `%LOCALAPPDATA%\SIPA\data\sipa.db` · Backup harian: `Documents\SIPA_Backup` · Log: `%LOCALAPPDATA%\SIPA\data\sipa.log`

### Operator, distribusi form & panduan

- Operator hanya mengisi form. Menu **Catat Data** menampilkan kartu form yang dibagikan ke dia; klik kartu untuk mengisi.
- Admin mengatur siapa yang memakai form di **Ubah form → Distribusi** (semua operator atau operator tertentu).
- Tiap form punya **panduan untuk operator** yang tampil di samping form saat diisi.
- Laporan, rekap, dan detail form dibuka admin & viewer.
- Hanya **admin utama** (satu orang, bisa diserahkan di Pengguna) yang bisa menghapus data. Data terhapus bisa dipulihkan dari **Data Terhapus**; nomornya tidak dipakai ulang.
- Kantor baru otomatis punya satu **form contoh** lengkap untuk berlatih.

### Tampilan

Lima pilihan tampilan: **Standar**, **Gelap zamrud**, **Kaca** (terang transparan, menu ikon ramping), **Neon malam**, dan **Bento cerah**.
Admin memilih tampilan kantor di Pengaturan → Tampilan aplikasi (ikut dipakai halaman masuk dan formulir publik di HP). Tiap akun bisa memilih sendiri di Akun Saya → Tampilan, atau *Ikuti kantor*. Hasil cetak selalu tampilan standar.

Menu akun ada di pojok kanan atas (klik nama). **Keluar** selalu meminta konfirmasi.

### Penawaran (add-on)

Menu **Penawaran** membuat surat penawaran bernomor dengan format yang bisa diatur sendiri (edisi open: aktif untuk uji; bisa dimatikan di Pengaturan → Add-on).

- **Penanda tangan:** nama, jabatan, tulisan di atas ttd ("Hormat kami,", "Mengetahui,"), **level**, gambar ttd/cap opsional.
- **Format surat:** nomor (`{NO}/{KODE}/{ROMAWI}/{THN}`), kop (kop kantor / logo + teks / gambar kop penuh / tanpa), isi template dengan isian `{{kode}}`, tabel barang/jasa + pajak, penutup, catatan kaki, ttd bawaan.
- **Isi template:** `**tebal**`, Tab = rata kolom, `>> ` rata kanan, `^^ ` rata tengah. Isian bawaan: `{{nomor}}`, `{{tanggal}}`, `{{tabel_item}}`, `{{subtotal}}`, `{{pajak}}`, `{{total}}`, `{{terbilang}}`, `{{kantor}}`.
- **Posisi tanda tangan** mengikuti level: terendah di kanan atas, lalu kiri atas, kanan bawah, kiri bawah; jumlah ganjil, yang tertinggi di tengah bawah. Level dan ttd bisa diubah per surat.
- Surat yang terbit tidak berubah walau format diubah. Tidak ada hapus: surat salah dibatalkan dengan alasan, nomor tetap terpakai.

### Persetujuan & laporan

- **Form ber-persetujuan:** di Ubah form → Persetujuan pilih *Butuh persetujuan* dan penyetujunya. Data menunggu di menu **Persetujuan**; nomor resmi keluar setelah disetujui.
- **Delegasi:** penyetuju bisa mewakilkan ke akun lain untuk rentang tanggal (semua form atau satu form). Keputusan tercatat dengan nama pewakil dan "a.n." penyetuju. Bisa dicabut kapan saja.
- **Laporan per form:** buka form → *Laporan & grafik*: periode 7 hari s.d. tahun ini atau tanggal bebas, grafik tren, status, per petugas, per penyetuju, sebaran jawaban, export Excel, cetak.

## Update

- **Otomatis (bawaan):** SIPA di komputer server memeriksa versi baru sendiri (3 menit setelah menyala, lalu tiap 6 jam),
  mengunduhnya di latar, mencocokkan ukuran & SHA-256, lalu memasangnya diam-diam saat SIPA tidak dipakai petugas
  selama 10 menit: backup dibuat, server berhenti ± 1 menit, lalu SIPA menyala lagi sendiri (jendela dibuka lagi bila tadi terbuka).
  Tanpa pertanyaan izin Windows. Bisa dimatikan di **Pengaturan → Update aplikasi**.
- **Dari aplikasi kapan saja:** **Pengaturan → Update aplikasi → Cek update** → **Unduh update** → **Pasang update**.
  Butuh internet di komputer server saat cek/unduh saja; pemakaian sehari-hari tetap tanpa internet.
- **Manual / tanpa internet:** unduh `SIPA.exe` terbaru di komputer lain, salin ke komputer server, dobel-klik.
  SIPA lama dihentikan otomatis, diganti, dinyalakan lagi.

Data tidak berubah saat update. 
Hapus: `SIPA.exe --uninstall` → SIPA dihentikan, shortcut & firewall dihapus, setelan sleep dikembalikan, aplikasi terhapus (data & backup tidak dihapus).

## Port

| Port | Untuk | Isi |
|---|---|---|
| 7420 | Petugas (PC & HP petugas) | Login, semua menu |
| 7421 | Pengunjung (HP via QR) | Hanya form publik — halaman admin & data tidak bisa dibuka |

## Fitur

- Setup wizard (hanya dari PC server), login, 3 peran (Admin / Operator / Viewer)
- Form builder 12 tipe field termasuk pilihan ganda (multi jawaban) & skala, 5 template siap pakai
- Penomoran resmi per form: format bebas `{KODE}/{NO}/{ROMAWI}/{THN}`, reset tahunan/bulanan — **tidak dobel** (diuji 25 simpan serentak)
- Form publik + poster QR A4 (QR WiFi + QR form), kode pendaftaran, Kotak Masuk → Proses (dapat nomor) / Tolak
- Data salah **dibatalkan, bukan dihapus** — nomor tetap; ubah isian tercatat di riwayat
- Rekap bulanan (per form, per hari, per petugas), ringkasan grafik per pertanyaan
- Export Excel (.xlsx) per form & rekap, cetak bukti pencatatan
- Backup otomatis harian + manual + folder kedua (flashdisk/jaringan) + restore 1 klik
- Log aktivitas, halaman Panduan & Cara Akses di dalam aplikasi
- Chat antar petugas: grup "Semua Petugas", pesan langsung, grup dengan anggota pilihan
- Semua teks poster QR & bukti pencatatan bisa diubah (bawaan kantor + per form)
- Update dari GitHub Releases langsung dari aplikasi
- Keamanan: password scrypt, kunci login 5x salah/15 menit, CSRF, rate limit & honeypot form publik, persetujuan data (UU PDP)

## Belum ada (sengaja, tahap berikutnya)

- Lisensi & aktivasi
- Upload foto/file di form, mode kiosk, logika kondisional
- Tanda tangan kode (code signing) → menghilangkan peringatan SmartScreen

## Rilis (untuk pengembang)

1. Samakan versi di `package.json` dan `src/util.js` (`VERSION`), mis. `0.3.0`. `npm run build` menolak bila beda.
2. Commit & push ke `main`. GitHub Actions (`.github/workflows/build.yml`) membangun `SIPA.exe` di Windows dan menjalankan uji E2E.
3. Buat tag: `git tag v0.3.0` lalu `git push origin v0.3.0`. Actions membangun, menguji, lalu menerbitkan
   Release berisi `SIPA.exe` + `SHA256SUMS.txt`. Tag dengan akhiran (`v0.3.0-beta`) jadi pra-rilis.
4. SIPA di kantor melihat versi baru lewat **Pengaturan → Update aplikasi** (memakai rilis terbaru non-pra-rilis).

## Build ulang

Butuh Node **22.23.5** persis (harus sama dengan `node.exe` Windows yang disuntik).

```
npm install
npm run vendor
npm run build
npm test            # atau: npm run test:exe (menguji dist/SIPA.exe)
```
Hasil: `dist/SIPA.exe` (Windows) dan, bila build di Linux, `dist/sipa-linux` (untuk uji).
Di Windows Node host versi apa pun boleh; di Linux harus Node 22.23.5.

Uji di Linux tanpa instalasi:
```
SIPA_HOME=/tmp/sipa SIPA_BACKUP_DIR=/tmp/sipa/backup ./dist/sipa-linux
```

## Struktur kode

| File | Isi |
|---|---|
| `src/main.js` | Titik masuk: mode installer / server tersembunyi (`--serve`) / portable |
| `ui/SipaApp.cs` | Jendela aplikasi SIPA di PC master (C# + WebView2) |
| `src/install.js` | Instalasi Windows (salin, shortcut, firewall via UAC), update, uninstall |
| `src/db.js` | SQLite bawaan Node (`node:sqlite`), skema, transaksi `BEGIN IMMEDIATE` |
| `src/forms.js` | Form, validasi, penomoran, pencatatan, kotak masuk, rekap, export |
| `src/routes-admin.js` | Semua halaman petugas (port 7420) |
| `src/routes-public.js` | Form publik (port 7421) |
| `src/ui.js` | CSS, JS klien (form builder), layout, render field |
| `src/print.js` | Poster QR A4 & bukti pencatatan |
| `src/xlsx.js` | Penulis .xlsx tanpa dependensi |
| `src/backup.js` | Backup harian, manual, restore |
| `src/auth.js` | Password, sesi, peran, batas login |
