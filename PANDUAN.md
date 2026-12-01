# Panduan Memasang Aplikasi Kasir Es Teh

Aplikasi ini dibuka lewat **browser** (Chrome, Safari, dll.), jadi bisa dipakai di HP, tablet, laptop, maupun komputer.
Ada satu **"server"** (komputer yang menjalankan aplikasi dan menyimpan data), lalu semua HP/laptop cukup membuka alamatnya.

Pilih salah satu cara:

| | **Cara A: di laptop/PC warung** | **Cara B: online (internet)** |
|---|---|---|
| Biaya | Gratis | Langganan hosting (Railway: ±US$5/bulan) |
| HP karyawan | Harus tersambung ke **WiFi/hotspot yang sama** dengan laptop | Cukup ada internet (kuota/WiFi apa saja) |
| Pemilik melihat laporan dari rumah | ❌ Tidak bisa (hanya saat di warung) | ✅ Bisa dari mana saja |
| Laptop harus menyala | ✅ Selama jam jualan | ❌ Tidak perlu |
| Tingkat kesulitan | Mudah | Sedang (sekali saja di awal) |

> **Saran:** karena tujuan utamanya agar Anda bisa memantau pemasukan tanpa menunggu laporan karyawan,
> **Cara B** paling cocok. Cara A bagus untuk mencoba dulu secara gratis.

---

## Cara A: Dijalankan di laptop/PC warung (Windows)

### Langkah 1 — Pasang Node.js (sekali saja)
1. Buka **https://nodejs.org** di laptop.
2. Klik tombol unduh versi **LTS**.
3. Buka file yang terunduh, lalu klik **Next** terus sampai **Finish** (pengaturan bawaan sudah benar).

### Langkah 2 — Unduh aplikasinya (sekali saja)
1. Buka **https://github.com/nailasyifa58/report-sales-es-teh** dan login ke akun GitHub Anda (repositori ini privat).
2. Klik tombol hijau **`<> Code`** → **Download ZIP**.
3. Buka folder *Downloads*, klik kanan file ZIP → **Extract All…** → **Extract**.
4. Pindahkan folder hasil ekstrak ke tempat yang mudah diingat, misalnya `Documents\kasir-es-teh`.

### Langkah 3 — Jalankan aplikasi
1. Di dalam folder tadi, **klik dua kali `MULAI-WINDOWS.bat`**.
2. Jika muncul layar biru *"Windows protected your PC"*: klik **More info** → **Run anyway**.
   (Muncul karena file ini dibuat sendiri, bukan dari toko aplikasi.)
3. Jika muncul peringatan **Windows Firewall**: centang **Private networks** → klik **Allow access**.
   *Ini penting supaya HP karyawan bisa membuka aplikasinya.*
4. Pertama kali, tunggu ±1 menit (aplikasi menyiapkan diri). Browser akan terbuka otomatis.
5. **Jangan tutup jendela hitam** selama aplikasi dipakai. Boleh di-*minimize*.

### Langkah 4 — Siapkan usaha Anda (sekali saja)
1. Di browser, isi **nama usaha**, **nama Anda**, dan **PIN** (4–6 angka). Centang "contoh menu" jika ingin mencoba.
2. Buka menu **Menu** → sesuaikan nama varian dan harga es teh Anda.
3. Buka menu **Karyawan** → **+ Tambah karyawan** → isi nama dan PIN untuk setiap karyawan.
4. 💡 **Buat satu akun pemilik cadangan** (peran: Pemilik), misalnya untuk pasangan/keluarga, supaya tetap bisa masuk bila PIN Anda lupa.

### Langkah 5 — Buka di HP karyawan
1. Sambungkan HP ke **WiFi yang sama** dengan laptop.
   - Tidak ada WiFi di warung? Nyalakan **hotspot** dari salah satu HP, lalu sambungkan laptop **dan** HP lain ke hotspot itu.
2. Lihat jendela hitam di laptop, cari baris:
   ```
   Di HP (WiFi yang sama): http://192.168.1.10:3000
   ```
   (angkanya akan berbeda di tempat Anda)
3. Di HP, buka **Chrome**, ketik alamat tersebut **persis** (termasuk `http://` dan `:3000`).
4. Jadikan seperti aplikasi:
   - **Android (Chrome):** ketuk **⋮** (kanan atas) → **Tambahkan ke layar utama**.
   - **iPhone (Safari):** ketuk tombol **Bagikan** (kotak dengan panah) → **Tambahkan ke Layar Utama**.
5. Sekarang ada ikon **Es Teh** di layar HP. Karyawan cukup ketuk ikon itu, pilih namanya, masukkan PIN.

### Setiap hari
1. Nyalakan laptop → klik dua kali **`MULAI-WINDOWS.bat`**.
2. Karyawan membuka ikon Es Teh di HP.
3. Atur laptop **agar tidak tidur (sleep)** selama jam jualan:
   *Settings → System → Power → Screen and sleep → "When plugged in, put my device to sleep after" → **Never***.
4. Selesai jualan: karyawan melakukan **Tutup Kasir**, lalu jendela hitam boleh ditutup.

### Mencadangkan data (penting!)
Semua data ada di folder **`data`** di dalam folder aplikasi.
Seminggu sekali, **salin folder `data`** ke flashdisk atau Google Drive.
Kalau laptop rusak, cukup ulangi Langkah 1–2 di laptop baru dan kembalikan folder `data`.

---

## Cara B: Online, bisa dipantau dari mana saja (Railway)

Railway adalah layanan hosting yang bisa langsung mengambil aplikasi dari GitHub Anda.
Paket **Hobby** sekitar **US$5/bulan** (sudah termasuk jatah pemakaian US$5); aplikasi sekecil ini biasanya cukup dengan paket itu.
Cek harga terbaru di https://railway.com/pricing.

### Langkah 1 — Daftar
1. Buka **https://railway.com** → **Login** → pilih **Login with GitHub** (pakai akun GitHub yang sama).
2. Pilih paket **Hobby** dan masukkan metode pembayaran bila diminta.

### Langkah 2 — Pasang aplikasi dari GitHub
1. Klik **New Project** → **Deploy from GitHub repo**.
2. Jika diminta, beri izin Railway mengakses repositori **report-sales-es-teh**.
3. Pilih **report-sales-es-teh**. Railway akan memasang aplikasi (tunggu sampai statusnya hijau / *Active*).

### Langkah 3 — Tambahkan penyimpanan permanen (WAJIB, sebelum dipakai)
Tanpa langkah ini, **data penjualan bisa hilang** setiap kali aplikasi diperbarui.
1. Di halaman proyek, klik kanan area kosong (atau tombol **+ Create / New**) → pilih **Volume**.
2. Pilih service aplikasi Anda (report-sales-es-teh).
3. Isi **Mount path** dengan:
   ```
   /data
   ```
4. Simpan. Aplikasi akan dipasang ulang otomatis.

### Langkah 4 — Buat alamat web
1. Klik kotak service aplikasi → tab **Settings** → bagian **Networking** → **Generate Domain**.
2. Anda mendapat alamat seperti `https://report-sales-es-teh-production.up.railway.app`.
   Catat alamat ini. Inilah alamat aplikasi Anda.

### Langkah 5 — Siapkan dan buka di HP
1. Buka alamat tadi di HP atau laptop → isi nama usaha, nama Anda, dan PIN (sama seperti Cara A, Langkah 4).
2. Tambahkan karyawan dan sesuaikan menu.
3. Di setiap HP karyawan **dan HP Anda**, buka alamat tersebut lalu **Tambahkan ke layar utama** (lihat Cara A, Langkah 5 nomor 4).

### Catatan Cara B
- **Zona waktu:** aplikasi memakai WIB. Jika warung Anda di WITA/WIT: klik service → **Variables** → **New Variable** →
  nama `APP_TIMEZONE`, nilai `Asia/Makassar` (WITA) atau `Asia/Jayapura` (WIT).
- **Pembaruan otomatis:** setiap kali kode di GitHub diperbarui, Railway memasang versi barunya sendiri. Data tetap aman di Volume.
- **Cadangan:** dari menu **Laporan**, unduh CSV penjualan & pengeluaran setiap bulan dan simpan di Google Drive.
- **Jangan bagikan** alamat aplikasi ke sembarang orang. Walau tetap butuh PIN untuk masuk, nama-nama karyawan tampil di halaman login.

---

## Kalau ada masalah

| Masalah | Solusi |
|---|---|
| Jendela hitam bilang *"Node.js belum terpasang"* | Ulangi Cara A Langkah 1, lalu **restart laptop**. |
| Jendela hitam bilang *"Port 3000 sudah dipakai"* | Aplikasi sudah berjalan di jendela lain. Langsung buka `http://localhost:3000`. |
| HP tidak bisa membuka alamat (Cara A) | Pastikan HP dan laptop di **WiFi/hotspot yang sama**; ketik alamat lengkap dengan `http://` dan `:3000`; jika dulu peringatan Firewall ditolak, buka *Windows Security → Firewall → Allow an app through firewall* → centang **Node.js** untuk *Private*. |
| Alamat di HP tiba-tiba tidak bisa dibuka lagi (Cara A) | Alamat (angka 192.168…) bisa berubah setelah router/hotspot dinyalakan ulang. Lihat alamat baru di jendela hitam, lalu buat ulang ikon di layar HP. |
| Karyawan salah PIN berkali-kali | Setelah 5 kali salah, login dikunci 1 menit. Tunggu lalu coba lagi. |
| Karyawan lupa PIN | Pemilik buka **Karyawan** → **Ubah / Reset PIN**. |
| Karyawan sudah keluar kerja | **Karyawan** → **Ubah** → hilangkan centang **Akun aktif**. Riwayat penjualannya tetap tersimpan. |
| Harga menu naik | **Menu** → **Ubah** → ganti harga. Transaksi lama tetap memakai harga lama. |
