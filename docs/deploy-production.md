# Naik versi di production

Migration versi ini hanya menambah: kolom `Product.catalog_updated_at`, `alternate_names`, `harga_beli`, dan `harga_beli_unit_besar`, kolom `PosTransaction.review_reason`, serta tabel `CashSession`, `Supplier`, `StockReceipt`, dan `StockReceiptItem`. Tidak ada kolom, tabel, atau baris yang dihapus.

## Urutan

1. Di setiap perangkat kasir, buka **Antrean Sinkron** dan tunggu sampai kosong.
2. Cadangkan database production, lalu pastikan file cadangannya bisa dibaca:

   ```bash
   pg_dump --format=custom --file=asiastore.dump "<alamat database production>"
   pg_restore --list asiastore.dump
   ```

3. Isi `PROD_DATABASE_URL` di `.env` server dengan alamat database production.
4. Jalankan migration **sebelum** aplikasi baru. Image Docker tidak menjalankannya sendiri:

   ```bash
   DATABASE_URL="<alamat database production>" pnpm exec prisma migrate status
   DATABASE_URL="<alamat database production>" pnpm exec prisma migrate deploy
   ```

   Bila `status` menyebut baseline belum diterapkan, ikuti dulu `prisma-production-migrate-baseline.md`.
5. Naikkan aplikasi baru, lalu buka tiap perangkat saat online supaya versinya ikut baru.

Setelah versi baru jalan, setiap perangkat menghapus transaksi yang lebih tua dari 90 hari dari penyimpanannya sendiri, hanya bila server menjawab bahwa datanya sudah tersimpan. Database server tidak ikut dibersihkan.

## Kembali ke versi lama

Jangan menjalankan server lama setelah perangkat memakai versi baru. Server lama tidak mengenal `stock_mode`, sehingga edit stok bisa terhitung dua kali. Perbaiki lewat versi baru berikutnya. Kolom dan tabel tambahan boleh dibiarkan.

## Jangan dijalankan

`prisma db push`, `prisma migrate reset`, dan `pnpm db:seed` (seed menimpa password akun `owner` dan `cashier`).
