# PRD SIPA v2.0 — Pilot LAN

Dec 16, 2026 · @Muhammad Arifin

## Ringkasan & status

SIPA adalah aplikasi pencatatan dan penomoran resmi untuk satu kantor, berjalan di jaringan lokal tanpa internet, dikirim sebagai satu file `SIPA.exe`. Versi 0.1.0-pilot sudah selesai dibangun dan lulus 50/50 uji end-to-end di Linux, dan pada 16 Des 2026 `SIPA.exe` diuji di Windows 11 asli: 53/53 uji mode server lulus, instal → update → uninstall berhasil; auto-start setelah restart, akses dari perangkat lain, dan antivirus belum diuji.

| Atribut | Nilai |
| --- | --- |
| Versi | 0.1.0-pilot |
| Tahap | MVP siap pilot, belum ada pengguna |
| Distribusi | 1 file `SIPA.exe` (84,4 MB) = installer + server + jendela aplikasi (`SIPA-UI.exe`, diekstrak saat instal) |
| Platform server | Windows 10/11 64-bit (PC A) |
| Klien | Browser di PC/HP mana pun dalam jaringan yang sama |
| Rencana pilot | 1 lokasi, 1 PC server, 3–5 pengguna |
| Kode | `SIPA-source.zip` → folder `sipa-app/` |

PRD ini menggantikan PRD v1.0 (SaaS cloud multi-tenant untuk kecamatan/kalurahan). Arah itu dihentikan karena tiga alasan: data warga di server luar negeri bertentangan dengan UU PDP dan PP 71/2019, pola beli langganan bulanan tidak cocok dengan anggaran instansi, dan OpenSID sudah gratis untuk segmen desa.

## Masalah, target pengguna, JTBD

SIPA menggantikan buku agenda, buku tamu kertas, dan rekap Excel manual di kantor kecil yang butuh nomor resmi berurutan.

**Masalah yang dipecahkan**

- Rekap bulanan manual memakan 2–4 jam per bulan (asumsi dari PRD v1.0, belum divalidasi).
- Nomor surat/registrasi dobel atau bolong karena dicatat di beberapa tempat.
- Buku tamu dan formulir pendaftaran kertas harus diketik ulang.
- Internet kantor tidak stabil, dan data pengunjung tidak boleh keluar kantor.

**Job to be done**

Saat melayani pengunjung atau mengeluarkan surat, petugas ingin langsung mendapat nomor resmi yang pasti unik, supaya rekap akhir bulan tinggal satu klik dan tidak ada nomor yang bentrok.

**Pengguna**

| Peran | Siapa | Akses |
| --- | --- | --- |
| Admin | Kepala TU / penanggung jawab | Semua menu: form, pengguna, pengaturan, backup, log |
| Operator | Petugas layanan | Catat data, proses/tolak isian publik, ubah, batalkan |
| Viewer | Pimpinan / auditor | Lihat, export, cetak |
| Pengunjung | Masyarakat / tamu | Hanya mengisi form publik lewat QR dari HP |

**Segmen pembeli: belum dikunci.** Hipotesis terkuat: notaris/PPAT (nomor akta wajib urut, laporan bulanan). Kandidat lain: klinik, TU sekolah/madrasah, koperasi/BMT. Segmen dipilih dari hasil pilot, bukan sebelum.

## Ruang lingkup

Versi pilot fokus pada satu kantor, satu PC server, tanpa lisensi; semua yang lain menunggu bukti pemakaian.

| Masuk (sudah dibangun) | Tidak masuk (sengaja ditunda) |
| --- | --- |
| Server lokal di 1 PC, diakses browser dari PC/HP lain | Cloud, sinkronisasi antar-kantor, multi-tenant |
| Form builder 12 tipe field + 5 template | Upload foto/file di form |
| Penomoran resmi otomatis, format per form | Logika kondisional (field muncul berdasarkan jawaban) |
| Form publik + poster QR A4 + kotak masuk | Mode kiosk layar penuh |
| Batal (bukan hapus), ubah dengan riwayat | Lisensi, aktivasi, website superadmin |
| Rekap bulanan, ringkasan grafik, export .xlsx | Code signing (menghilangkan peringatan SmartScreen) |
| Backup harian, folder kedua, restore 1 klik | Notifikasi WhatsApp/email, integrasi aplikasi lain |
| 3 peran, log aktivitas, panduan di dalam aplikasi | Aplikasi mobile native |
| Installer otomatis, update, uninstall | macOS / Linux sebagai server produksi |

## Arsitektur & keputusan terkunci

Satu proses Node di PC A melayani dua port: 7420 untuk petugas dan 7421 khusus form publik (bisa diubah di `data\config.json`; installer memilih pasangan kosong lain bila bentrok), dengan satu database SQLite sebagai satu-satunya sumber data.

```mermaid
flowchart LR
  staff["PC / HP petugas<br/>http://IP-PC-A:7420"] --> p3000
  visitor["HP pengunjung<br/>scan QR WiFi + form<br/>http://IP-PC-A:7421"] --> p3001
  subgraph PCA["PC A - SIPA.exe (Node 22.23.5 SEA)"]
    p3000["Port 7420 - petugas<br/>login, form, data, rekap, pengaturan, backup"] --> db[("SQLite sipa.db<br/>WAL + BEGIN IMMEDIATE")]
    p3001["Port 7421 - publik<br/>daftar form + isi form"] --> db
  end
  db --> backup["Backup harian (VACUUM INTO)<br/>Documents\\SIPA_Backup + folder kedua"]
```

Petugas dan pengunjung masuk lewat port berbeda, tetapi menulis ke database yang sama; backup menyalin database itu sekali sehari.

**Keputusan terkunci** (jangan diubah tanpa alasan kuat)

| Keputusan | Alasan |
| --- | --- |
| Node Single Executable Application (SEA) → `SIPA.exe` | Satu file, pengguna tidak perlu install Node |
| Database `node:sqlite` bawaan Node, bukan `better-sqlite3` | Tanpa modul native, bisa dibundel lintas platform dari Linux |
| Node dikunci di **22.23.5** | Blob SEA harus dibuat dengan versi Node yang sama dengan `node.exe` Windows (`node-win-x64@22.23.5`) |
| SQLite mode WAL + transaksi `BEGIN IMMEDIATE` | Banyak PC menulis bersamaan tanpa nomor dobel |
| HTML dirender server, JS klien minimal, tanpa build frontend | Ringan, offline, tidak ada CDN |
| Dependensi runtime hanya `qrcode` | Penulis .xlsx, router HTTP, zip dibuat sendiri |
| Port petugas (7420) terpisah dari publik (7421) | Tamu di WiFi yang sama tidak bisa membuka halaman admin |
| QR dibuat offline di server | Tidak bergantung layanan luar |
| Data di `%LOCALAPPDATA%\SIPA\data` | Instal per-pengguna, tidak butuh hak admin kecuali firewall |
| `SIPA.exe` sekaligus installer | Satu file untuk instal, update, uninstall |
| Tidak ada Express / framework | Ukuran kecil, kontrol penuh atas keamanan header |
| PC master memakai **jendela aplikasi** `SIPA-UI.exe` (C# WinForms + WebView2), server `SIPA.exe --serve` jalan di latar tanpa konsol (16 Des 2026) | Admin di PC master butuh aplikasi desktop, bukan tab browser; PC lain tetap lewat URL. WebView2 sudah ada di Windows 10/11 → +0,9 MB, bukan +100 MB seperti Electron. Dikompilasi `csc.exe` bawaan Windows, dibundel sebagai aset SEA. Pengecualian sadar atas "tanpa modul native": DLL WebView2 hanya dipakai jendela, tidak oleh server |
| Menutup jendela aplikasi tidak mematikan server tanpa ditanya | Tombol X / Alt+F4 → dialog: **Ya** tutup jendela saja (server tetap jalan), **Tidak** matikan server juga (dengan konfirmasi kedua), **Batal**. Ditutup Windows/Task Manager → tanpa dialog, server tetap jalan. Server juga bisa dimatikan lewat Pengaturan → Matikan server |

## Fitur & persyaratan fungsional

Semua modul di tabel ini sudah dibangun di v0.1.0 dan tercakup uji end-to-end.

| Modul | Persyaratan | File utama |
| --- | --- | --- |
| Setup awal | Hanya dari PC server (localhost). Isi nama kantor, alamat, akun admin. Muncul otomatis saat belum ada pengguna | `routes-admin.js` |
| Login & sesi | Sesi 12 jam, diperpanjang otomatis. Kunci 15 menit setelah 5x salah per username+IP | `auth.js` |
| Pengguna | Admin tambah pengguna, ubah peran, reset password, nonaktifkan. Minimal 1 admin aktif | `routes-admin.js` |
| Form builder | 12 tipe: teks singkat, paragraf, angka, email, no. HP, tanggal, jam, pilihan tunggal, dropdown, pilihan ganda (min/max), skala, judul bagian. Urutkan, wajib, tampil di daftar. Maks 80 field | `ui.js`, `forms.js` |
| Template | Kosong, Pendaftaran Layanan, Buku Tamu, Agenda Surat Keluar, Survei Kepuasan | `templates.js` |
| Penomoran | Format token `{KODE}` `{NO}` `{ROMAWI}` `{BLN}` `{THN}` `{TGL}`, digit 1–8, reset tahunan/bulanan/tidak. Pratinjau di builder | `forms.js` |
| Input petugas | Simpan langsung dapat nomor resmi, status Tercatat | `routes-admin.js` |
| Form publik | Port publik (7421), daftar form aktif, persetujuan data wajib, kode pendaftaran per perangkat, kuota, jadwal buka–tutup, 1 isian per HP | `routes-public.js` |
| Kotak masuk | Isian publik status Baru → Proses (dapat nomor resmi + catatan) atau Tolak (alasan wajib). Badge jumlah di menu | `routes-admin.js` |
| Detail data | Semua isian, keterangan, riwayat perubahan per data | `routes-admin.js` |
| Ubah & batal | Ubah isian dengan diff di riwayat. Batal dengan alasan; nomor tetap terpakai | `forms.js` |
| Daftar & filter | Per form dan semua form: status, tanggal, pencarian teks, 50 per halaman | `forms.js` |
| Ringkasan | Grafik batang per pertanyaan pilihan & skala, rata-rata skala | `forms.js` |
| Rekap | Per bulan: per form × status, per hari, per petugas. Export 3 sheet | `forms.js` |
| Export | .xlsx per form sesuai filter, header beku, kolom field diarsipkan ikut | `xlsx.js` |
| Cetak | Poster QR A4 (QR WiFi + QR form), bukti pencatatan dengan kop & tanda tangan | `print.js` |
| Teks cetak | Semua tulisan poster & bukti bisa diubah (judul, deskripsi, judul kotak QR, langkah, catatan kaki, teks pembuka/catatan bukti, label & nama tanda tangan). Urutan: per form → bawaan kantor (Pengaturan → Teks cetak) → bawaan SIPA. `**tebal**`, isi `-` = sembunyikan. Hanya admin | `printtext.js` |
| Update aplikasi | Otomatis seperti app Murotal & Adzan (electron-updater): cek 3 menit setelah server nyala lalu tiap 6 jam, unduh di latar, pasang senyap (`SIPA.exe --update`, tanpa UAC) saat 10 menit tanpa aktivitas petugas, SIPA menyala lagi sendiri; versi baru dicatat `app.updated` di log. Bisa dimatikan. Manual: Pengaturan → Update aplikasi (admin, hanya dari PC server): cek rilis terbaru di GitHub `AfinMuh/sipa`, unduh `SIPA.exe` di latar, cocokkan ukuran + SHA-256 + header `MZ`, backup `sebelum-update`, jalankan installer lewat `Start-Process`. Tanpa internet → pesan jelas, update manual lewat flashdisk | `update.js`, `routes-update.js` |
| Chat petugas | Ruang "Semua Petugas" (semua pengguna aktif), pesan langsung 1:1, grup dengan anggota pilihan (tambah anggota, keluar grup). Kirim tanpa reload, pesan baru diambil tiap 3 detik, badge belum dibaca di menu. Hanya port petugas; pesan tidak bisa diubah/dihapus | `chat.js`, `routes-chat.js` |
| Pengaturan | Kop (nama, alamat, logo ≤ 400 KB), alamat server untuk QR, WiFi tamu, folder backup 1 & 2 | `routes-admin.js` |
| Backup | Otomatis 1x/hari, manual, salin ke folder kedua, simpan 30 file, unduh, restore dengan backup pengaman | `backup.js` |
| Log aktivitas | Semua aksi penting dengan pengguna, IP, detail | `db.js` |
| Cara Akses & Panduan | Alamat terdeteksi, QR akses, troubleshooting, IP statis, panduan pemakaian | `routes-admin.js` |

## Model data

Sebelas tabel SQLite di `src/db.js`; semua waktu disimpan sebagai string lokal `YYYY-MM-DD HH:MM:SS` agar urutan string sama dengan urutan waktu.

| Tabel | Kolom kunci | Catatan |
| --- | --- | --- |
| `settings` | `key`, `value` | Nama kantor, alamat, logo (data URL), `server_host`, WiFi, folder backup, status backup terakhir |
| `users` | `username` (unik, tanpa beda huruf besar/kecil), `password_hash`, `role`, `active` | Peran: `admin`, `operator`, `viewer` |
| `sessions` | `token_hash` (SHA-256), `user_id`, `expires_at` | Token mentah hanya di cookie `sipa_s` |
| `forms` | `slug` (unik), `is_public`, `is_active`, `number_code`, `number_format`, `number_reset`, `number_pad`, `reg_prefix`, `consent_text`, `open_at`, `close_at`, `max_responses`, `one_per_device` | Satu builder untuk form internal & publik |
| `form_fields` | `form_id`, `field_key` (`f1`, `f2`, … stabil), `type`, `options_json`, `archived` | Field yang dihapus dari form yang sudah punya data → `archived = 1`, bukan dihapus |
| `counters` | `scope`, `value` | `rec:{form}:{tahun}` / `rec:{form}:{tahun-bulan}` / `rec:{form}` untuk nomor resmi; `reg:{form}:{tahun}` untuk kode pendaftaran |
| `records` | `form_id`, `source` (`internal`/`publik`), `status`, `reg_code`, `record_number`, `answers_json`, `device_id`, `consent_at`, alasan tolak/batal | Unik: (`form_id`, `record_number`) dan (`form_id`, `reg_code`) |
| `audit_log` | `user_id`, `action`, `entity`, `entity_id`, `detail_json`, `ip` | `user_id` kosong = pengunjung/sistem |
| `chat_rooms` | `kind` (`all`/`dm`/`group`), `name`, `dm_key` (unik, `idKecil:idBesar`) | Ruang id 1 = "Semua Petugas", anggotanya implisit (semua pengguna aktif) |
| `chat_members` | (`room_id`, `user_id`), `last_read_id` | Dasar hitungan belum dibaca. Untuk ruang `all` baris dibuat saat pertama dibaca |
| `chat_messages` | `room_id`, `user_id`, `body` (≤ 2000 huruf) | Tidak ada ubah/hapus. Aksi grup (buat, tambah, keluar) masuk `audit_log`; pesan tidak |

Kolom `forms.print_json` (teks cetak per form) ditambahkan lewat `migrate()` di `db.js` untuk database lama.

Jawaban disimpan di `answers_json` dengan kunci `field_key`, misalnya `{"f1":"Budi","f7":["KTP","KK"]}`. Pilihan ganda disimpan sebagai array berurutan sesuai opsi.

## Aturan bisnis kritis

Nomor resmi hanya dibuat sekali, di dalam transaksi, dan tidak pernah dihapus atau dipakai ulang; ini inti nilai SIPA dan wajib dijaga di setiap perubahan kode.

```mermaid
stateDiagram-v2
  [*] --> Baru: isian publik (kode REG-2026-0001)
  [*] --> Tercatat: input petugas (langsung bernomor)
  Baru --> Tercatat: Proses (nomor resmi dibuat)
  Baru --> Ditolak: Tolak + alasan
  Tercatat --> Batal: Batalkan + alasan (nomor tetap terpakai)
  Ditolak --> [*]
  Batal --> [*]
```

Isian publik menunggu di Kotak Masuk tanpa nomor resmi; nomor baru keluar saat petugas memproses atau mencatat langsung.

1. **Nomor resmi** dibuat saat data tercatat: input petugas langsung, isian publik saat diproses. Pengambilan nomor memakai `INSERT … ON CONFLICT DO UPDATE … RETURNING` di dalam `BEGIN IMMEDIATE`.
2. **Kode pendaftaran** (`REG-2026-0001`) hanya untuk isian publik dan bukan nomor resmi. Isian spam atau ditolak tidak memakan nomor resmi.
3. **Tidak ada hapus data.** Data salah dibatalkan dengan alasan wajib; nomornya tetap tercatat sehingga urutan tidak bolong.
4. **Ubah isian** hanya untuk status Baru dan Tercatat. Setiap perubahan disimpan di `audit_log` sebagai daftar `dari → ke`.
5. **Status hanya bergerak maju**: Baru → Tercatat atau Ditolak; Tercatat → Batal. Ditolak dan Batal adalah status akhir.
6. **Field yang dihapus** dari form yang sudah punya data diarsipkan; jawaban lama tetap tampil di detail dan export.
7. **Kode pendaftaran** di halaman sukses hanya ditampilkan ke perangkat yang mengirim (dicocokkan dengan cookie `sipa_dev`).
8. **Kuota form publik** dihitung dari isian yang tidak ditolak, dicek ulang di dalam transaksi.
9. **Isian publik dibatasi** 5 per perangkat dan 10 per IP dalam 10 menit, plus honeypot `website`.
10. **Restore** selalu membuat backup pengaman `_sebelum-restore` dulu, lalu menghapus semua sesi.

## Keamanan & privasi

Data tidak pernah keluar dari PC server; keamanan difokuskan pada tamu yang satu WiFi dengan server dan pada petugas yang salah tindakan.

| Ancaman | Kontrol | Lokasi |
| --- | --- | --- |
| Tamu membuka halaman admin | Port publik hanya melayani `/`, `/f/*`, aset; selain itu 404 | `routes-public.js` |
| Tebak password | scrypt (N=16384) + salt; kunci 15 menit setelah 5x gagal per username+IP | `auth.js` |
| Pencurian sesi | Token acak 32 byte, disimpan sebagai hash; cookie `HttpOnly`, `SameSite=Strict` | `auth.js`, `http.js` |
| CSRF | POST ditolak jika `Origin`/`Referer` beda host | `http.js` |
| XSS / clickjacking | Semua output di-escape; CSP tanpa script inline; `X-Frame-Options: DENY` | `http.js`, `ui.js` |
| Spam form publik | Rate limit perangkat & IP, honeypot, kuota, 1 isian per HP | `forms.js` |
| Setup dibajak dari PC lain | `/setup` hanya dari localhost | `routes-admin.js` |
| Matikan server dari jaringan | `/_sipa/shutdown` hanya dari localhost + kunci acak per sesi di `instance.key` | `routes-admin.js` |
| Kehilangan data | Backup harian + folder kedua + restore dengan backup pengaman | `backup.js` |
| Data pribadi (UU PDP) | Persetujuan wajib di form publik, waktu persetujuan dicatat | `forms.js` |

**Batasan yang diterima:** koneksi LAN memakai HTTP biasa (password lewat jaringan tanpa enkripsi), `device_id` dari cookie bisa dihapus pengunjung, dan siapa pun yang tahu password WiFi bisa mengisi form dari luar ruangan. Penguncian login berbasis username juga bisa dipakai untuk mengunci admin selama 15 menit.

## Instalasi, update, backup

`SIPA.exe` memeriksa lokasinya sendiri: dijalankan dari luar folder instalasi berarti mode installer, dari dalam folder instalasi berarti mode server. Di PC master, pengguna membuka **`SIPA-UI.exe`** (jendela aplikasi) lewat ikon SIPA; jendela itu yang menyalakan server.

| Program | Peran |
| --- | --- |
| `SIPA-UI.exe` | Jendela aplikasi (WebView2). Belum ada server → jalankan `SIPA.exe --serve` tersembunyi, tunggu `/_sipa/ping`, lalu buka `http://localhost:<port petugas>` (port dari `data\config.json`). Server gagal → dialog berisi baris `FATAL` terakhir dari `sipa.log`. Satu jendela utama (mutex); link tab baru (cetak) → jendela SIPA baru; situs luar → browser. `--server` = nyalakan server saja (Startup) |
| `SIPA.exe --serve` | Server tanpa konsol. Tidak pernah masuk mode installer. Error fatal → tulis `sipa.log`, keluar kode 1 |
| `SIPA.exe` (di folder instalasi, tanpa flag) | Serahkan ke `SIPA-UI.exe` lalu keluar |
| `SIPA.exe --portable` | Mode lama untuk uji/dev: konsol + browser |

**Instalasi (dobel-klik `SIPA.exe` dari Downloads)**

1. Jika SIPA lama sedang berjalan, hentikan lewat `/_sipa/shutdown` dengan kunci dari `instance.key`.
2. Tutup `SIPA-UI.exe` yang terbuka, salin diri ke `%LOCALAPPDATA%\SIPA\app\SIPA.exe` (coba ulang 10x jika file terkunci), ekstrak `SIPA-UI.exe` + 3 DLL WebView2 dari aset SEA ke folder yang sama.
3. PowerShell tanpa admin: shortcut Desktop & Start Menu → `SIPA-UI.exe`; Startup → `SIPA-UI.exe --server` (saat login hanya server, tanpa jendela).
4. PowerShell dengan **satu** prompt UAC: aturan firewall port petugas & publik (bawaan 7420,7421) + aturan program, matikan sleep & hibernate saat dicolok listrik. Sukses ditandai file `firewall.ok`.
5. Buka `SIPA-UI.exe` yang terpasang, lalu installer menutup diri setelah 4 detik.

**Mode server**

- Jika port petugas sudah dijawab SIPA → buka jendela SIPA (atau browser), lalu keluar (tidak menjalankan dua server).
- Buka database, tulis `instance.key` baru. Jika port 3000/3001 sudah dijawab program lain → error jelas dengan nama programnya (Windows tidak selalu menolak bind ganda). Dengarkan di `::` (IPv4+IPv6), kembali ke `0.0.0.0` bila IPv6 mati.
- Mode `--portable`: tampilkan banner alamat akses; buka `http://localhost:3000` (atau `/setup`) kecuali `--startup`. Error fatal → pesan jelas dan konsol tidak langsung tertutup.
- Mode `--serve`: tanpa banner/browser; error fatal hanya ke `sipa.log` (ditampilkan `SIPA-UI.exe`).

**Update:** jalankan `SIPA.exe` versi baru; langkah instalasi yang sama menghentikan, mengganti, dan menyalakan ulang. Data tidak tersentuh.

**Uninstall:** `SIPA.exe --uninstall` menghentikan SIPA, menghapus shortcut, aturan firewall, dan folder aplikasi, serta mengembalikan setelan sleep; data & backup tetap ada.

**Backup:** `VACUUM INTO` ke `Documents\SIPA_Backup` sekali per hari (dicek tiap 30 menit, pertama 1 menit setelah start), salinan ke folder kedua jika diisi, 30 file terakhir disimpan per folder.

| Lokasi | Isi |
| --- | --- |
| `%LOCALAPPDATA%\SIPA\app\SIPA.exe` | Aplikasi terpasang |
| `%LOCALAPPDATA%\SIPA\data\sipa.db` | Database (+ `-wal`, `-shm`) |
| `%LOCALAPPDATA%\SIPA\data\sipa.log` | Log mulai, berhenti, error, backup |
| `%LOCALAPPDATA%\SIPA\data\instance.key` | Kunci shutdown, diganti tiap start |
| `Documents\SIPA_Backup\sipa_YYYYMMDD_HHMMSS_*.db` | Backup |

Variabel lingkungan untuk uji: `SIPA_HOME`, `SIPA_DATA`, `SIPA_BACKUP_DIR`, `SIPA_PORT`, `SIPA_PUBLIC_PORT`. Flag: `--startup`, `--portable` (lewati instalasi), `--uninstall`.

## Status pengujian & risiko terbuka

Logika aplikasi sudah teruji menyeluruh di Linux; seluruh jalur khusus Windows (UAC, firewall, shortcut, update) belum pernah dijalankan.

**Sudah teruji (16 Des 2026, binary Linux dengan kode identik)**

- 50/50 uji end-to-end Playwright: setup, form builder, input, form publik di viewport HP, kotak masuk, proses, ubah, batal, export, poster, rekap, pengguna & peran, keamanan, backup & restore.
- 25 penyimpanan serentak → 26 nomor unik berurutan 001–026.
- .xlsx dibuka dengan openpyxl, QR di PDF poster terbaca kembali dengan OpenCV.
- Instance kedua terdeteksi; shutdown dengan kunci salah ditolak (403).
- Struktur PE `SIPA.exe` diverifikasi dengan `pefile`: blob SEA ada, fuse aktif, ikon & info versi terpasang, sertifikat Node dilepas.

**Sudah teruji di Windows 11 asli (16 Des 2026)**

- Build `SIPA.exe` di Windows (Node host bebas, blob dibuat `node.exe` 22.23.5 vendor).
- `npm run test:exe`: `SIPA.exe --portable` lulus 53/53 uji (50 lama + port bentrok + IPv6 + folder backup di Panduan).
- Mode installer (dijalankan dari Terminal biasa, port 3200/3201 karena 3000 dipakai Docker): salin ke `%LOCALAPPDATA%\SIPA\app`, 3 shortcut (Startup dengan `--startup`, minimized), 1 prompt UAC → 2 aturan firewall, server menyala dari exe terpasang. UAC yang dibiarkan ~2 menit batal sendiri → pesan "Izin ditolak… jalankan lagi" tampil dengan benar.
- Update: exe baru menghentikan SIPA lama lewat `instance.key`, menimpa, menyalakan ulang (PID berganti, data tetap).
- Jendela aplikasi (16 Des 2026): installer membuka `SIPA-UI.exe` (judul "Setup SIPA — SIPA"), server `--serve` tanpa konsol; menutup jendela → server tetap jalan & dijawab dari IP LAN; ikon dibuka lagi → memakai server yang sama; port 3000 dipakai Docker → dialog "SIPA tidak bisa dinyalakan" dengan pesan dari log. `npm run test:exe` 55/55 (tambah: tombol Matikan server).
- Chat, teks cetak, dialog tutup (16 Des 2026): `npm test` dan `npm run test:exe` 83/83. Dialog tutup `SIPA-UI.exe` diuji dengan pesan Win32 (SC_CLOSE): Batal → jendela tetap; Tidak → Batal → server tetap; Ya → jendela tutup, server jalan; Tidak → OK → server berhenti (log: "dimatikan dari jendela aplikasi").
- Uninstall (setelah diperbaiki): server dihentikan, shortcut & firewall dihapus, setelan sleep dikembalikan, folder `app` terhapus sendiri setelah jendela ditutup; data & backup tetap.
- Folder data dengan spasi dan karakter non-ASCII (`Budi Santoso Ñandú 田中`), instance kedua terdeteksi, shutdown dengan kunci.
- **Temuan & perbaikan:**
  - Port 3000 dipakai Docker, tetapi SIPA tetap menampilkan "BERJALAN" karena Windows mengizinkan bind ganda; `localhost` (= `::1`) membuka aplikasi lain. Kini dicek sebelum listen (pesan menyebut nama aplikasinya) dan server mendengarkan IPv4+IPv6.
  - Uninstall tidak menghentikan server, tidak menghapus aplikasi, dan tidak mengembalikan setelan sleep. Kini ketiganya dilakukan; setelan sleep asli disimpan di `data\power-asli.txt` saat instal pertama.
  - Proses anak Node di Windows ikut mati saat Node keluar (job object libuv) dan PowerShell detached tanpa konsol tidak jalan → hapus-diri memakai cucu lewat `Start-Process`.
  - Backup default `%USERPROFILE%\Documents\SIPA_Backup` bukan folder Documents yang terlihat di Explorer bila Documents dipindah ke OneDrive (tetap di luar OneDrive = data tidak ke cloud, sesuai UU PDP). Panduan kini menampilkan path sebenarnya.
- **Catatan uji:** installer yang dijalankan dari dalam aplikasi Claude desktop (MSIX) tertulis ke folder virtual `Packages\Claude_…\LocalCache`, bukan `%LOCALAPPDATA%` asli; uji installer harus dari Terminal/Explorer biasa.

**Belum teruji**

- [x] Mode installer `SIPA.exe` di Windows 11 asli
- [ ] Mode installer di Windows 10
- [x] Prompt UAC, aturan firewall, shortcut
- [ ] Auto-start setelah restart / login ulang
- [ ] Akses dari PC kedua dan HP lewat WiFi kantor (firewall sudah benar, belum dicoba dari perangkat lain)
- [x] Update (exe baru menimpa yang berjalan) dan uninstall
- [ ] Nama pengguna Windows dengan spasi / karakter non-ASCII
- [ ] Antivirus (Defender, Smadav) terhadap exe tanpa tanda tangan

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| SmartScreen & antivirus memblokir exe tanpa tanda tangan | Pengguna awam berhenti di langkah pertama | Code signing (Rp 3–8 jt/tahun, estimasi); sementara panduan "More info → Run anyway" |
| AP/client isolation di router | PC/HP lain tidak bisa mengakses walau satu WiFi | Cek di halaman Cara Akses; matikan isolation atau pakai kabel |
| IP PC A berubah | Poster QR dan bookmark mati | IP statis / DHCP reservation, alamat bisa dikunci di Pengaturan |
| HP pengunjung pindah ke data seluler | Form publik "tidak dapat dijangkau" | Poster: QR WiFi + petunjuk matikan data seluler |
| PC A rusak tanpa backup kedua | Data hilang permanen | Peringatan di menu Backup sampai folder kedua diisi |
| `node:sqlite` masih berlabel eksperimental di Node 22 | API bisa berubah di versi Node lain | Versi Node dikunci 22.23.5 |
| Jendela SIPA ditutup | ~~Server berhenti~~ Tidak lagi: server jalan di latar, terpisah dari jendela | Matikan hanya lewat Pengaturan; auto-start server saat login |
| WebView2 Runtime tidak ada (Windows 10 lama yang tidak pernah update) | Jendela SIPA tidak bisa tampil | `SIPA-UI.exe` memberi tahu lalu membuka SIPA di browser; server tetap jalan |

## Roadmap & kill criteria pilot

Tiap fase hanya dimulai setelah gerbang fase sebelumnya lulus; lisensi dan website superadmin baru dibangun setelah ada klien yang bayar.

1. **Fase 0 — Uji Windows** (sebelum ke lokasi)
   - Jalankan checklist "Belum teruji" di 1–2 PC Windows berbeda dan 3 jaringan (WiFi rumah, router ISP, kantor nyata).
   - Gerbang: instal, akses dari PC kedua dan HP, restart, update semua berhasil.
2. **Fase 1 — Pilot 1 lokasi, 30 hari**
   - Pasang di satu kantor dari segmen yang dipilih, latih petugas maksimal 30 menit.
   - Gerbang = kill criteria di bawah.
3. **Fase 2 — Siap jual**
   - Lisensi offline bertanda tangan (Ed25519): Machine ID 2-dari-3 komponen, lisensi habis = read-only, batas jumlah pengguna, anti-mundur jam.
   - Pembuat lisensi berupa CLI dulu; website superadmin (Laravel + Filament) setelah ≥ 5 klien bayar.
   - Code signing, installer Inno Setup opsional.
4. **Fase 3 — Fitur atas permintaan nyata**
   - Upload file, mode kiosk, logika kondisional, template per segmen — hanya yang diminta ≥ 2 klien.

**Kill criteria pilot (ditetapkan sebelum mulai)**

| Ukuran | Lulus | Hentikan / pivot |
| --- | --- | --- |
| Hari aktif dalam 30 hari | ≥ 20 hari ada data tercatat | < 10 hari |
| Rekap akhir bulan | 100% lewat SIPA | Masih ketik ulang manual |
| Komitmen bayar | Bersedia bayar/DP harga riil (usulan Rp 1,5–2,5 jt lisensi + 20%/tahun maintenance) | "Kalau gratis saja" |
| Rekomendasi | Menyebut ke kantor lain tanpa diminta | Tidak ada |

Harga di atas adalah asumsi yang belum divalidasi.

## Panduan kerja untuk Claude Code

Ekstrak `SIPA-source.zip`, buka folder `sipa-app/` di Claude Code, lalu baca `CLAUDE.md` dan `docs/PRD.md` yang sudah ada di root repo.

**Struktur kode**

| File | Tanggung jawab |
| --- | --- |
| `src/main.js` | Titik masuk: mode installer/server, banner, buka browser, error fatal |
| `src/install.js` | Instalasi Windows lewat PowerShell, UAC, update, uninstall |
| `src/db.js` | Skema, helper `q()` (cache statement, ubah `undefined`/boolean), `tx()` = `BEGIN IMMEDIATE`, pengaturan, `audit()` |
| `src/forms.js` | Domain: form, validasi, penomoran, pencatatan, kotak masuk, rekap, export |
| `src/routes-admin.js` | Semua halaman petugas (port 3000) |
| `src/routes-public.js` | Form publik (port 7421) |
| `src/http.js` | Router, cookie, body, CSRF, header keamanan, halaman error |
| `src/ui.js` | CSS, JS klien (form builder), layout, render field |
| `src/print.js` | Poster QR A4, bukti pencatatan, CSS cetak |
| `src/xlsx.js`, `src/backup.js`, `src/auth.js`, `src/net.js`, `src/templates.js`, `src/util.js` | Pendukung |
| `build.mjs` | esbuild → blob SEA → suntik ke `node.exe` → ikon & info versi |

**Perintah**

```
npm install
npm pack node-win-x64@22.23.5 && mkdir -p vendor && tar xzf node-win-x64-22.23.5.tgz -C vendor
node build.mjs
SIPA_HOME=/tmp/sipa SIPA_BACKUP_DIR=/tmp/sipa/backup ./dist/sipa-linux
```

**Aturan untuk setiap perubahan**

- Node harus **22.23.5**; `build.mjs` berhenti jika berbeda.
- Jangan tambah modul native atau framework. Dependensi runtime baru harus JS murni dan dibundel esbuild.
- Semua penulisan yang mengambil nomor atau mengubah status wajib di dalam `db.tx()`.
- Query selalu lewat `db.q()`; parameter `undefined` dan boolean tidak diterima `node:sqlite` langsung.
- Teks yang tampil ke pengguna dalam Bahasa Indonesia sederhana; pesan error menjelaskan langkah berikutnya.
- Tidak ada script inline di HTML (CSP): JS klien hanya di `ui.JS` yang disajikan sebagai `/assets/app.js`.
- Setiap aksi yang mengubah data menulis `db.audit()`.
- Halaman baru di port 3000 harus lewat middleware login dan `need(c, '<peran>')` bila perlu.
- Jangan pernah membuat jalur hapus data pencatatan; gunakan status Batal.
- Setiap fitur baru ditambah ke uji end-to-end sebelum dianggap selesai.

**Tugas berikutnya**

- [x] `npm test` / `npm run test:exe` menyalakan server data bersih otomatis (`tests/run.mjs`)
- [x] Uji mode installer `SIPA.exe` di Windows 11 asli, perbaiki temuan
- [ ] Sisa checklist Windows: Windows 10, restart/auto-start, akses dari PC & HP lain, antivirus
- [ ] Tambah CI build (GitHub Actions runner Windows) yang juga menjalankan exe sekali
- [ ] Modul lisensi offline (Fase 2), dimulai dari format payload & CLI pembuat lisensi
