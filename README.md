# Kasir & Laporan Penjualan Es Teh

Aplikasi web untuk usaha minuman es teh. Karyawan **tidak perlu lagi membuat laporan**:
setiap penjualan dicatat lewat layar kasir (ketuk menu → Bayar), dan laporan
**harian, bulanan, dan tahunan** langsung tersusun otomatis untuk pemilik.

## Kenapa ini menyelesaikan masalah "karyawan malas lapor"

| Masalah | Solusi di aplikasi |
|---|---|
| Karyawan tidak mau menulis laporan | Tidak ada laporan yang perlu ditulis. Mencatat penjualan = menekan tombol menu dan **Bayar**. Lebih cepat daripada menghitung kembalian di kepala. |
| Pemilik tidak tahu pemasukan | Dashboard pemilik menampilkan pemasukan **hari ini, bulan ini, tahun ini**, dibandingkan dengan kemarin / bulan lalu / tahun lalu. |
| Uang setoran tidak cocok | **Tutup Kasir**: karyawan menghitung uang tunai di laci, aplikasi membandingkan dengan tunai yang seharusnya, dan selisih (kurang/lebih) tercatat untuk pemilik. |
| Transaksi "dihapus" diam-diam | Transaksi tidak bisa dihapus, hanya **dibatalkan dengan alasan wajib**. Pemilik melihat siapa yang membatalkan, kapan, dan kenapa. Kasir tidak bisa membatalkan transaksi yang sudah masuk tutup kasir. |
| Tidak tahu siapa yang berjualan | Setiap karyawan login dengan **PIN sendiri**; setiap transaksi tercatat atas nama kasir. |
| Harga dimainkan | Harga diambil dari daftar menu di server, bukan diketik kasir. |

## Fitur

**Kasir (karyawan)**
- Layar kasir yang cocok untuk HP/tablet: menu per kategori, keranjang, jumlah ±.
- Pembayaran Tunai (tombol cepat uang pas/20rb/50rb/100rb + hitung kembalian), QRIS, Transfer.
- Struk di layar dan bisa dicetak.
- Riwayat transaksi hari ini & pembatalan dengan alasan.
- Tutup kasir (setor) dengan perhitungan selisih.

**Pemilik**
- Dashboard: pemasukan hari ini / bulan ini / tahun ini, grafik 7 hari, aktivitas kasir hari ini, peringatan pembatalan.
- Laporan: hari ini, kemarin, 7/30 hari, bulan ini, bulan lalu, tahun ini, tahun lalu, atau rentang tanggal bebas.
  - Grafik pemasukan per hari (atau per bulan untuk rentang panjang) + tabel.
  - Menu terlaris, per kategori, per kasir, metode pembayaran, jam ramai.
  - **Unduh ke Excel (CSV)**.
- Daftar transaksi dengan filter tanggal/kasir/status, dan laporan tutup kasir.
- Kelola menu & harga (banyak varian rasa/ukuran, kategori bebas). Mengubah harga tidak mengubah transaksi lama.
- Kelola karyawan (tambah, reset PIN, nonaktifkan).

## Menjalankan

Butuh **Node.js 22.13 atau lebih baru** (database memakai SQLite bawaan Node, tanpa instalasi database terpisah).

```bash
npm install
npm start
```

Buka `http://localhost:3000`. Saat pertama kali dibuka, isi nama usaha, nama pemilik, dan PIN
(opsional: centang "Isi dengan contoh menu"). Lalu tambahkan karyawan di menu **Karyawan**.

### Dipakai dari HP karyawan

- **Di warung (satu jaringan WiFi):** jalankan di laptop/PC, lalu buka alamat yang dicetak di terminal
  (mis. `http://192.168.1.10:3000`) dari HP karyawan. Di HP bisa "Tambahkan ke Layar Utama" agar terasa seperti aplikasi.
- **Agar pemilik bisa memantau dari mana saja:** pasang di server/VPS atau layanan hosting Node.js
  (Railway, Render, Fly.io, dsb.) dengan penyimpanan permanen untuk folder `data/`, dan gunakan HTTPS.

### Pengaturan (environment variable)

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` | `3000` | Port server |
| `DB_FILE` | `data/esteh.db` | Lokasi file database |
| `APP_TIMEZONE` | `Asia/Jakarta` | Zona waktu untuk menentukan "hari ini" (WIB). Gunakan `Asia/Makassar` (WITA) atau `Asia/Jayapura` (WIT) bila perlu. |

**Cadangkan** file `data/esteh.db` secara berkala; semua data penjualan ada di file itu.

## Pengembangan

```bash
npm test     # tes API: alur jualan, pembatalan, tutup kasir, laporan, hak akses
```

Struktur:

```
src/db.js       skema database (SQLite)
src/app.js      API (Express): login PIN, menu, transaksi, tutup kasir, laporan, ekspor CSV
src/server.js   menjalankan server
public/         tampilan web (HTML/CSS/JS tanpa build step)
test/           tes otomatis
```
