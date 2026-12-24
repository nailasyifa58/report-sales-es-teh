# Kasir & Laporan Es Teh

Aplikasi web kasir untuk usaha minuman es teh. Karyawan mencatat setiap penjualan cukup dengan mengetuk menu lalu **Bayar**, sehingga laporan pemasukan harian, bulanan dan tahunan terbentuk sendiri tanpa perlu karyawan membuat laporan.

Seperti aplikasi Jurnal Quran: **tidak perlu localhost / laptop menyala**. Tampilannya situs statis (GitHub Pages) dan datanya disimpan di **Supabase**, jadi bisa dibuka dari HP kasir dan HP/laptop pemilik di mana saja.

👉 **Cara memasang langkah demi langkah: [PANDUAN.md](PANDUAN.md)**

## Fitur

- **Kasir (POS)**: ketuk menu, pilih Tunai / QRIS / Transfer, hitung kembalian, struk.
- **Tetap jalan saat internet putus**: penjualan disimpan di HP lalu dikirim otomatis saat online (tidak tercatat dua kali).
- **Login PIN per karyawan**: setiap penjualan tercatat atas nama kasir yang melayani. PIN dikunci makin lama bila berkali-kali salah.
- **Tutup kasir**: kasir menghitung uang di laci, aplikasi menunjukkan selisih (kurang/lebih) ke pemilik.
- **Pengeluaran**: belanja es batu, bahan, gaji, sewa, dll. Pengeluaran dari laci otomatis mengurangi setoran.
- **HPP per menu**: daftar bahan + resep (takaran) → HPP dihitung otomatis dan disimpan di setiap penjualan. Bisa juga diketik langsung.
- **Laporan keuangan**: laba rugi (penjualan − HPP − biaya operasional + pendapatan lain), arus kas, menu paling menguntungkan.
- **Catatan kas lengkap**: belanja bahan, biaya operasional, beli peralatan, ambil uang pribadi, tambahan modal, pendapatan lain.
- **Laporan pemilik**: dashboard hari ini / bulan ini / tahun ini, grafik, menu terlaris, jam ramai, per kasir, unduh CSV (Excel).
- **Pembatalan transaksi wajib beralasan** dan terlihat oleh pemilik.
- Bisa dipasang di layar utama HP (PWA).

## Berkas

| Berkas | Isi |
|---|---|
| `index.html`, `app.js`, `style.css` | tampilan aplikasi |
| `konfigurasi.js` | alamat & kunci *publishable* Supabase |
| `supabase.sql` | tabel + fungsi basis data, dijalankan sekali di SQL Editor Supabase |
| `sw.js` | mode offline |
| `supabase.js` | pustaka `@supabase/supabase-js` 2.119.2 (MIT, lihat `supabase.LICENSE.txt`) |
| `test/` | pengujian otomatis (khusus pengembang) |

## Keamanan singkat

- Kunci di `konfigurasi.js` adalah kunci **publishable** yang memang boleh terlihat. **Jangan** pernah menaruh kunci *secret* / *service_role*.
- Tabel disimpan di skema `kasir` yang tidak dibuka ke internet. Browser hanya bisa memanggil fungsi `kasir_*`, dan setiap fungsi memeriksa sesi login PIN.
- Pemilik pertama hanya bisa dibuat dengan **kode pemasangan** yang muncul di SQL Editor.

## Untuk pengembang

Butuh Node.js 22+ dan PostgreSQL 15+ lokal (database kosong):

```bash
npm install
DATABASE_URL=postgres://postgres@127.0.0.1:5432/kasir_test npm test      # menguji supabase.sql
DATABASE_URL=postgres://postgres@127.0.0.1:5432/kasir_dev npm run tiruan # mencoba aplikasi di http://localhost:54321
```

Sebelum `npm run tiruan`, jalankan `test/emulasi-supabase.sql` lalu `supabase.sql` di database tersebut. `test/postgrest-tiruan.js` meniru Data API Supabase (memanggil fungsi sebagai peran `anon`) dan menyajikan berkas situs.
