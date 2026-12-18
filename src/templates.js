'use strict';
// Template form siap pakai — mempercepat "pakai pertama kali"
const T = {
  kosong: {
    name: 'Kosong', desc: 'Mulai dari nol.',
    def: { title: '', number_code: '', is_public: false, fields: [{ type: 'short_text', label: 'Nama', required: true, show_in_list: true }] },
  },
  pendaftaran: {
    name: 'Pendaftaran Layanan (publik)', desc: 'Pengunjung isi sendiri lewat QR, petugas memproses.',
    def: {
      title: 'Pendaftaran Layanan', number_code: 'LYN', is_public: true, reg_prefix: 'REG',
      guide_text: `# Isian dari HP pengunjung
- Isian masuk ke **Kotak Masuk** dengan kode pendaftaran (mis. REG-…).
- Minta pengunjung menunjukkan kode di HP-nya, cari kodenya, lalu buka.
# Memproses
1. Cocokkan nama & dokumen yang dibawa dengan isian.
2. Klik **Proses & beri nomor**. Nomor resmi langsung keluar.
3. Bila tidak lengkap / salah, klik **Tolak** dan tulis alasannya.
! Pengunjung tanpa HP: isi lewat **Catat data** di loket.`,
      description: 'Isi data di bawah sebelum dipanggil petugas.',
      fields: [
        { type: 'section', label: 'Data Diri' },
        { type: 'short_text', label: 'Nama lengkap', required: true, show_in_list: true },
        { type: 'phone', label: 'Nomor HP / WhatsApp', required: true, show_in_list: true },
        { type: 'paragraph', label: 'Alamat' },
        { type: 'section', label: 'Keperluan' },
        { type: 'radio', label: 'Jenis layanan', required: true, show_in_list: true, options: ['Surat keterangan', 'Legalisir', 'Konsultasi', 'Lainnya'] },
        { type: 'checkbox', label: 'Dokumen yang dibawa', options: ['KTP', 'KK', 'Surat pengantar', 'Pas foto'] },
        { type: 'paragraph', label: 'Keterangan tambahan' },
      ],
    },
  },
  bukutamu: {
    name: 'Buku Tamu (publik)', desc: 'Pengganti buku tamu kertas.',
    def: {
      title: 'Buku Tamu', number_code: 'TAMU', is_public: true, reg_prefix: 'TAMU', number_reset: 'bulanan',
      guide_text: `# Tamu datang
- Tamu mengisi sendiri dari HP lewat QR di meja tamu.
- Tamu tanpa HP: isi lewat **Catat data**, tanya nama, instansi, tujuan, keperluan.
# Setelah diisi
1. Buka **Kotak Masuk**, pilih isian tamu.
2. Klik **Proses & beri nomor**, lalu antar tamu ke bagian yang dituju.
! Nomor tamu kembali ke 1 setiap bulan.`,
      number_format: '{KODE}/{NO}/{BLN}/{THN}',
      fields: [
        { type: 'short_text', label: 'Nama', required: true, show_in_list: true },
        { type: 'short_text', label: 'Instansi / asal', show_in_list: true },
        { type: 'phone', label: 'Nomor HP' },
        { type: 'dropdown', label: 'Bertemu dengan', required: true, show_in_list: true, options: ['Pimpinan', 'Bagian Umum', 'Bagian Pelayanan', 'Lainnya'] },
        { type: 'paragraph', label: 'Keperluan', required: true },
      ],
    },
  },
  suratkeluar: {
    name: 'Agenda Surat Keluar (internal)', desc: 'Penomoran surat otomatis untuk petugas.',
    def: {
      title: 'Surat Keluar', number_code: 'SK', is_public: false, number_format: '{NO}/{KODE}/{ROMAWI}/{THN}', number_pad: 3,
      guide_text: `# Sebelum mengisi
- Siapkan draf surat: tanggal, tujuan, perihal.
# Mengisi
1. **Tanggal surat** = tanggal yang tertulis di surat.
2. **Tujuan** = nama instansi / orang penerima.
3. **Perihal** = sama persis dengan perihal di surat.
4. Klik **Simpan & ambil nomor**, lalu salin nomor ke surat.
! Surat batal dikirim? Buka datanya, klik **Batalkan** + alasan. Nomor tidak dipakai ulang.`,
      fields: [
        { type: 'date', label: 'Tanggal surat', required: true, show_in_list: true },
        { type: 'short_text', label: 'Tujuan', required: true, show_in_list: true },
        { type: 'short_text', label: 'Perihal', required: true, show_in_list: true },
        { type: 'dropdown', label: 'Sifat', options: ['Biasa', 'Penting', 'Segera', 'Rahasia'] },
        { type: 'number', label: 'Jumlah lampiran', options: { min: 0, max: 100 } },
      ],
    },
  },
  survei: {
    name: 'Survei Kepuasan (publik)', desc: 'Skala 1–5 + saran.',
    def: {
      title: 'Survei Kepuasan Layanan', number_code: 'SRV', is_public: true, reg_prefix: 'SRV', one_per_device: true,
      guide_text: `# Untuk petugas
- Survei diisi pengunjung dari HP lewat QR setelah dilayani.
- Isi lewat **Catat data** hanya bila pengunjung minta dibantu; bacakan pertanyaannya, pilihan nilai tetap dari pengunjung.
# Nilai skala
- 1 = paling buruk, 5 = paling baik.
! Jangan mengisi survei atas nama pengunjung tanpa persetujuan mereka.`,
      fields: [
        { type: 'radio', label: 'Layanan yang diterima', required: true, show_in_list: true, options: ['Surat keterangan', 'Legalisir', 'Konsultasi', 'Lainnya'] },
        { type: 'scale', label: 'Kecepatan pelayanan', required: true, show_in_list: true, options: { min: 1, max: 5, min_label: 'Sangat lambat', max_label: 'Sangat cepat' } },
        { type: 'scale', label: 'Keramahan petugas', required: true, options: { min: 1, max: 5, min_label: 'Buruk', max_label: 'Sangat baik' } },
        { type: 'checkbox', label: 'Yang perlu diperbaiki', options: ['Waktu tunggu', 'Informasi syarat', 'Ruang tunggu', 'Sikap petugas', 'Tidak ada'] },
        { type: 'paragraph', label: 'Saran' },
      ],
    },
  },
};

// Form contoh untuk kantor baru (dibuat sekali saat setup awal). Memakai semua jenis isian
// + panduan lengkap supaya admin & operator bisa langsung berlatih.
const SAMPLE = {
  title: 'Contoh: Permohonan Surat Keterangan', number_code: 'CTH', is_public: false, number_pad: 3,
  number_format: '{NO}/{KODE}/{ROMAWI}/{THN}', is_sample: true,
  description: 'Form latihan. Coba isi, lihat nomornya keluar, cetak buktinya. Nonaktifkan bila sudah tidak perlu.',
  guide_text: `# Ini form contoh
Pakai untuk berlatih. Data latihan bisa dihapus oleh admin utama, dan form ini bisa dinonaktifkan dari **Form & Layanan**.
# Langkah mengisi
1. Tanya pemohon satu per satu sesuai urutan kolom.
2. Kolom bertanda bintang merah (*) wajib diisi.
3. **NIK** harus 16 angka, **No. HP** diawali 08.
4. **Jenis surat** pilih satu. **Dokumen dibawa** boleh lebih dari satu.
5. Periksa sekali lagi, lalu klik **Simpan & ambil nomor**.
# Setelah tersimpan
- Nomor resmi langsung keluar, mis. 001/CTH/XII/2026.
- Klik **Cetak bukti** untuk diberikan ke pemohon.
- Salah ketik? Klik **Ubah isian**. Semua perubahan tercatat di riwayat.
- Permohonan dibatalkan? Klik **Batalkan** + alasan. Nomor tidak dipakai lagi.
! Bingung? Tanyakan admin lewat menu **Chat**.`,
  fields: [
    { type: 'section', label: 'Data pemohon' },
    { type: 'short_text', label: 'Nama lengkap', required: true, show_in_list: true, placeholder: 'Sesuai KTP' },
    { type: 'short_text', label: 'NIK', required: true, help_text: '16 angka, lihat KTP.', placeholder: '3201xxxxxxxxxxxx' },
    { type: 'phone', label: 'No. HP / WhatsApp', required: true },
    { type: 'date', label: 'Tanggal lahir' },
    { type: 'paragraph', label: 'Alamat', required: true },
    { type: 'section', label: 'Permohonan' },
    { type: 'radio', label: 'Jenis surat', required: true, show_in_list: true, options: ['Keterangan domisili', 'Keterangan usaha', 'Keterangan tidak mampu', 'Lainnya'] },
    { type: 'checkbox', label: 'Dokumen dibawa', help_text: 'Centang semua yang ditunjukkan pemohon.', options: ['KTP', 'Kartu Keluarga', 'Surat pengantar RT/RW', 'Pas foto'] },
    { type: 'dropdown', label: 'Keperluan', required: true, options: ['Melamar kerja', 'Pendaftaran sekolah', 'Bantuan sosial', 'Perbankan', 'Lainnya'] },
    { type: 'number', label: 'Jumlah rangkap', options: { min: 1, max: 5 } },
    { type: 'time', label: 'Jam datang' },
    { type: 'scale', label: 'Kepuasan pemohon', options: { min: 1, max: 5, min_label: 'Kurang', max_label: 'Puas' } },
    { type: 'paragraph', label: 'Catatan petugas' },
  ],
};

module.exports = T;
Object.defineProperty(module.exports, 'SAMPLE', { value: SAMPLE, enumerable: false }); // tidak muncul di daftar template
