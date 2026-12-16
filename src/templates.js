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

module.exports = T;
