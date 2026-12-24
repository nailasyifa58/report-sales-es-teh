# Panduan Memasang Aplikasi Kasir Es Teh

Sekarang aplikasi ini bekerja **seperti Jurnal Quran**:

- **Tampilan** aplikasi ditaruh di internet (GitHub Pages, gratis).
- **Data** (penjualan, pengeluaran, karyawan) disimpan di **Supabase** (gratis).
- **Tidak perlu laptop menyala / localhost.** Cukup buka alamat aplikasinya dari HP atau laptop mana saja.

Ada 4 langkah, semuanya cukup dilakukan **sekali**. Kerjakan dari laptop/komputer supaya lebih mudah (HP juga bisa).

---

## Langkah 1 — Siapkan basis data di Supabase

Aplikasi ini **sudah diatur memakai proyek Supabase yang sama dengan Jurnal Quran**, jadi Anda tidak perlu membuat proyek baru.
Data kasir disimpan di tempat terpisah (namanya `kasir`), sehingga **tidak bercampur dan tidak mengganggu** data jurnal.

1. Buka **https://supabase.com/dashboard** lalu masuk (akun yang sama dengan Jurnal Quran).
2. Klik proyek Jurnal Quran Anda.
3. Di menu kiri, klik **SQL Editor** (ikon `>_`).
4. Klik **New query** (atau tombol **+**).
5. Buka file **`supabase.sql`** dari repositori ini (di GitHub: klik file `supabase.sql` → tombol **Copy raw file** 📋).
6. **Tempel semuanya** ke kotak SQL Editor, lalu klik **Run** (atau tekan Ctrl+Enter).
   - Jika muncul peringatan *"potentially destructive operation"*, klik **Run this query**. Itu muncul karena ada perintah pengaman `drop function`/`revoke`. Data Jurnal Quran tidak disentuh.
7. Di bagian bawah (**Results**) akan muncul tulisan seperti:

   ```
   Selesai. KODE PEMASANGAN Anda: 3FA9C1D2
   ```

   ✍️ **Catat kode 8 huruf/angka itu.** Kode ini dibutuhkan sekali saja di Langkah 3, supaya hanya Anda yang bisa menjadi pemilik aplikasi.

> **Kalau aplikasi diperbarui** (misalnya saat fitur HPP ditambahkan), cukup ulangi langkah 3–6 dengan isi `supabase.sql` yang terbaru. Data lama tetap aman, dan hasilnya akan bertuliskan *"Aplikasi sudah pernah disiapkan, data lama aman."*

<details>
<summary>Ingin proyek Supabase tersendiri? (tidak wajib)</summary>

1. Di dashboard Supabase klik **New project**, beri nama mis. `kasir-esteh`, buat kata sandi database, pilih region **Southeast Asia (Singapore)**.
2. Setelah proyek jadi, jalankan `supabase.sql` seperti di atas.
3. Buka **Project Settings → Data API**: salin **Project URL**. Lalu **Project Settings → API Keys**: salin kunci **Publishable** (`sb_publishable_...`).
4. Di GitHub, buka file `konfigurasi.js` → ikon pensil ✏️ → ganti nilai `url` dan `key` → **Commit changes**.
5. **Jangan** pernah memakai kunci *secret* / *service_role* di file itu.

Catatan: paket gratis Supabase maksimal 2 proyek aktif, dan proyek yang tidak dipakai 7 hari akan dijeda (bisa diaktifkan lagi). Memakai proyek yang sama dengan Jurnal Quran membuat keduanya tetap aktif.
</details>

---

## Langkah 2 — Taruh aplikasi di internet (GitHub Pages)

Repositori `report-sales-es-teh` saat ini **privat**. GitHub Pages gratis hanya untuk repositori **publik**. Pilih salah satu:

### Pilihan A (disarankan): jadikan repositori publik

**Apakah aman?** Ya. Yang terlihat publik hanya *kode tampilan* aplikasi, sama seperti Jurnal Quran.
Data penjualan **tidak ada di GitHub**; data ada di Supabase dan hanya bisa dibuka dengan PIN.

1. Buka **https://github.com/nailasyifa58/report-sales-es-teh** → **Settings** (⚙️ di atas).
2. Gulir paling bawah ke **Danger Zone** → **Change repository visibility** → **Change to public** → konfirmasi.
3. Masih di **Settings**, klik **Pages** di menu kiri.
4. Pada **Build and deployment → Source** pilih **Deploy from a branch**.
5. Pada **Branch** pilih **`claude/beverage-sales-reporting-app-ist7i9`** dan folder **`/ (root)`** → **Save**.
6. Tunggu 1–2 menit, lalu muat ulang halaman Pages. Akan muncul alamat seperti:

   **`https://nailasyifa58.github.io/report-sales-es-teh/`**

   Itulah alamat aplikasi kasir Anda. 🎉

### Pilihan B: tetap privat, pakai Netlify (gratis)

1. Di GitHub, klik **`<> Code` → Download ZIP**, lalu ekstrak (klik kanan → *Extract All*).
2. Buka **https://app.netlify.com/drop** dan daftar/masuk (bisa pakai akun GitHub).
3. Seret (drag) **folder hasil ekstrak** ke kotak di halaman itu.
4. Netlify memberi alamat seperti `https://nama-acak.netlify.app`. Ganti nama di **Site configuration → Change site name** bila perlu.

   Kekurangannya: setiap kali aplikasi diperbarui, Anda harus mengunggah ulang foldernya.

---

## Langkah 3 — Buka aplikasi & siapkan akun pemilik

1. Buka alamat aplikasi dari Langkah 2.
2. Isi formulir **Selamat datang**:
   - **Kode pemasangan**: kode dari Langkah 1.
   - **Nama usaha**, **nama Anda**, dan **PIN** (disarankan **6 angka** dan jangan mudah ditebak, karena aplikasi ini bisa dibuka dari internet).
   - Biarkan centang **contoh menu** jika ingin langsung mencoba (bisa diubah nanti).
3. Klik **Mulai**. Anda masuk ke **Dashboard** pemilik.
4. Buka **Akun** (di HP: **Lainnya**) → **Pengaturan usaha** → pilih **zona waktu** toko (WIB/WITA/WIT) → **Simpan**.
5. Buka **Menu** → ubah nama varian & harga sesuai menu Anda.
6. Buka **Karyawan** → **+ Tambah karyawan** → isi nama dan PIN untuk setiap karyawan.

---

## Langkah 4 — Pasang di HP karyawan & HP Anda

Kirim alamat aplikasi ke karyawan (mis. lewat WhatsApp), lalu di HP masing-masing:

**Android (Chrome):** buka alamatnya → ketuk menu **⋮** → **Tambahkan ke layar utama** / **Instal aplikasi**.
**iPhone (Safari):** buka alamatnya → ketuk **Bagikan** (kotak dengan panah ↑) → **Tambah ke Layar Utama**.

Sekarang ada ikon 🧋 di layar HP yang terbuka seperti aplikasi biasa.

---

## Cara pakai sehari-hari

**Karyawan:**
1. Buka aplikasi → pilih nama → masukkan PIN.
2. Setiap ada pembeli: ketuk menu → pilih **Tunai/QRIS/Transfer** → **Bayar & Simpan**.
3. Belanja pakai uang laci (es batu, gas, dll.)? Catat di **Pengeluaran**.
4. Selesai jaga: buka **Tutup Kasir** → hitung uang di laci → kirim.

**Anda (pemilik):** buka **Dashboard** kapan saja untuk melihat pemasukan hari ini, bulan ini, tahun ini, dan laba. Detail ada di **Laporan** (bisa diunduh ke Excel/CSV).

### Kalau internet putus
- Halaman **Kasir** tetap bisa dipakai. Penjualan disimpan di HP dan muncul tulisan *"Sedang offline · ... transaksi menunggu dikirim"*.
- Begitu internet kembali, transaksi **terkirim otomatis** (tidak akan tercatat dua kali).
- **Tutup Kasir** baru bisa dilakukan setelah semua transaksi offline terkirim.
- Jangan menghapus data browser / *cache* di HP kasir saat masih ada transaksi yang belum terkirim.
- Supaya bisa offline, aplikasi harus **pernah dibuka dengan internet** dulu di HP tersebut.

---

## HPP & laporan laba rugi

**HPP** (harga pokok penjualan) = modal bahan untuk 1 porsi. Dengan HPP, laporan bisa menghitung **laba bersih** yang sebenarnya.

### Mengisi HPP (sekali di awal, lalu bila harga bahan berubah)
1. Buka **Bahan & HPP** (di HP: **Lainnya → Bahan & HPP**).
2. **Tambah bahan** satu per satu: nama, satuan, harga beli, dan isi kemasannya.
   Contoh: *Gula pasir* · gram · Rp18.000 · isi 1.000 (karena 1 kg = 1.000 gram). Aplikasi menghitung harga per gram sendiri.
   Jangan lupa bahan kemasan: cup, sedotan, plastik, dan es batu.
3. Di daftar **HPP per menu**, ketuk **Atur resep** → pilih bahan dan takarannya untuk **1 porsi** → **Simpan resep**.
4. Malas mengatur resep? Buka **Menu → Ubah** dan ketik saja perkiraan **HPP per porsi**.
5. Jika muncul tombol **Isi HPP penjualan lama**, ketuk sekali agar penjualan sebelum HPP diisi ikut terhitung.

Harga gula naik? Cukup ubah harga gula di **Bahan & HPP**. HPP semua menu ikut berubah untuk penjualan berikutnya, sedangkan laporan lama tidak berubah.

### Jenis catatan di halaman Pengeluaran
Pilih **Jenis** yang tepat supaya laporan benar (aplikasi menebak otomatis dari nama, tapi bisa diganti):

| Jenis | Contoh | Masuk laba rugi? |
|---|---|---|
| Belanja bahan | teh, gula, sirup, cup, es batu | Tidak langsung (sudah lewat HPP) |
| Biaya operasional | gaji, sewa, listrik, gas, air | Ya, mengurangi laba |
| Beli peralatan | blender, freezer, gerobak | Tidak (barang awet) |
| Ambil uang pribadi | uang usaha dipakai pribadi | Tidak (bukan biaya usaha) |
| **Uang masuk:** Tambahan modal | uang pribadi dimasukkan ke usaha | Tidak (bukan pendapatan) |
| **Uang masuk:** Pendapatan lain | jual kardus bekas | Ya, menambah laba |

Uang masuk hanya bisa dicatat pemilik: buka **Pengeluaran** → tombol **⬇ Uang masuk**.

### Membaca laporan
Di halaman **Laporan** ada:
- **Laba rugi**: Penjualan − HPP = *laba kotor*; dikurangi biaya operasional (ditambah pendapatan lain) = **laba bersih**.
- **Arus kas**: semua uang yang benar-benar masuk dan keluar, termasuk beli peralatan, ambil uang pribadi, dan tambahan modal.
- **Menu paling menguntungkan**: untung per menu, bukan hanya yang paling laris.
- Tombol **⬇ Laba rugi (CSV)** untuk dibuka di Excel / Google Sheets.

---

## Cadangan data (backup)

Data aman di Supabase. Sebagai cadangan tambahan, sebulan sekali buka **Laporan** → pilih **Bulan lalu** → klik **⬇ Penjualan (CSV)** dan **⬇ Pengeluaran (CSV)**. File bisa dibuka dengan Excel / Google Sheets.

---

## Kalau ada masalah

| Masalah | Solusi |
|---|---|
| Muncul *"Aplikasi belum terhubung ke Supabase"* | Isi `konfigurasi.js` (lihat bagian *proyek tersendiri* di Langkah 1). |
| Muncul *"Tidak bisa terhubung ke Supabase"* | Periksa internet. Jika internet normal, buka dashboard Supabase: proyek mungkin sedang **Paused** → klik **Restore project**. |
| *"Could not find the function public.kasir_..."* | `supabase.sql` belum dijalankan (atau belum lengkap). Ulangi Langkah 1. |
| *"Kode pemasangan salah"* | Jalankan ulang `supabase.sql` dan pakai kode yang baru muncul. |
| Lupa kode pemasangan | Jalankan ulang `supabase.sql`; kodenya muncul lagi selama aplikasi belum disiapkan. |
| Karyawan lupa PIN | Pemilik: **Karyawan** → **Ubah / Reset PIN**. |
| Pemilik lupa PIN | Di Supabase **SQL Editor** jalankan: `update kasir.users set pin_hash = extensions.crypt('654321', extensions.gen_salt('bf', 8)) where role = 'owner'; delete from kasir.login_fail;` lalu masuk dengan PIN `654321` dan segera ganti PIN di **Akun**. |
| PIN *"Terlalu banyak PIN salah"* | Tunggu sesuai waktu yang tertulis. Setiap 5 kali salah, waktu tunggu jadi 2× lebih lama. |
| Tampilan belum berubah setelah pembaruan | Tutup aplikasi lalu buka lagi (dengan internet). |
| Jam/tanggal transaksi selisih | Atur zona waktu di **Akun → Pengaturan usaha**. |

---

### Catatan untuk versi lama (laptop/localhost)

Versi sebelumnya (Node.js + `MULAI-WINDOWS.bat`) sudah diganti. Data dari versi lama **tidak ikut pindah otomatis**. Jika sempat dipakai dan datanya penting, unduh dulu CSV-nya dari versi lama sebagai arsip.
