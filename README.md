# SIPA

Aplikasi pencatatan dan penomoran resmi untuk kantor. Berjalan di jaringan kantor, tanpa perlu internet.

**[⬇ Download SIPA.exe versi terbaru](https://github.com/AfinMuh/sipa/releases/latest/download/SIPA.exe)** · [Semua versi](https://github.com/AfinMuh/sipa/releases)

## Cara pasang

1. Unduh `SIPA.exe` di PC yang akan menyimpan data (Windows 10/11 64-bit).
2. Klik dua kali. Kalau muncul "Windows protected your PC", klik **More info → Run anyway**.
3. Klik **Yes** saat Windows meminta izin, supaya HP dan PC lain di kantor bisa mengakses SIPA.
4. Isi nama kantor dan akun admin. Selesai.

Versi berikutnya terpasang lewat **Pengaturan → Update aplikasi**. Data kantor tetap tersimpan.

## Memeriksa file

Tiap rilis menyertakan `SHA256SUMS.txt`. Cocokkan dengan hasil perintah ini di PowerShell:

```powershell
Get-FileHash .\SIPA.exe
```

Repo ini hanya berisi rilis aplikasi.
