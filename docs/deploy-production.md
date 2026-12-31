# Naik versi di production

Migration versi ini hanya menambah: kolom `Product.catalog_updated_at`, `alternate_names`, `harga_beli`, dan `harga_beli_unit_besar`, kolom `PosTransaction.review_reason`, serta tabel `CashSession`, `Supplier`, `StockReceipt`, dan `StockReceiptItem`. Tidak ada kolom, tabel, atau baris yang dihapus.

## Urutan

Semua perintah dijalankan di server, di folder proyek, dalam satu terminal yang sama. Server hanya butuh Docker dan Git.

1. Di setiap perangkat kasir, buka **Antrean Sinkron** dan tunggu sampai kosong.
2. Isi `PROD_DATABASE_URL` di `.env` server dengan alamat database production, lalu ambil kode baru:

   ```bash
   git pull
   ```

3. Baca alamat database dari `.env`. Baris kedua hanya menampilkan nama host dan database, tanpa password:

   ```bash
   export DATABASE_URL="$(grep '^PROD_DATABASE_URL=' .env | cut -d= -f2- | tr -d '"\r')"
   echo "${DATABASE_URL##*@}"
   ```

4. Cadangkan database. Lanjutkan hanya bila perintah kedua menampilkan daftar tabel:

   ```bash
   docker run --rm --add-host=host.docker.internal:host-gateway -v "$PWD:/backup" postgres:18-alpine pg_dump --format=custom --file=/backup/asiastore.dump "${DATABASE_URL%%\?*}"
   docker run --rm -v "$PWD:/backup" postgres:18-alpine pg_restore --list /backup/asiastore.dump
   ```

   Pindahkan `asiastore.dump` ke tempat aman di luar folder proyek. Isinya data toko.

5. Buat image untuk migration, lalu lihat statusnya. Perintah ini belum mengubah database:

   ```bash
   docker build --target builder -t asiastore-migrate .
   docker run --rm --add-host=host.docker.internal:host-gateway -e DATABASE_URL asiastore-migrate pnpm exec prisma migrate status
   ```

   Yang belum diterapkan seharusnya hanya tiga migration berawalan `20261231`. Bila ada yang lain, berhenti. Bila baseline ikut disebut, ikuti dulu `prisma-production-migrate-baseline.md`.

6. Jalankan migration **sebelum** aplikasi baru. Image aplikasi tidak menjalankannya sendiri:

   ```bash
   docker run --rm --add-host=host.docker.internal:host-gateway -e DATABASE_URL asiastore-migrate pnpm exec prisma migrate deploy
   ```

7. Naikkan aplikasi baru:

   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   docker logs --tail 20 asiastore-gsd
   ```

8. Buka tiap perangkat saat online supaya versinya ikut baru, lalu coba satu penjualan.

Setelah versi baru jalan, setiap perangkat menghapus transaksi yang lebih tua dari 90 hari dari penyimpanannya sendiri, hanya bila server menjawab bahwa datanya sudah tersimpan. Database server tidak ikut dibersihkan.

## Kembali ke versi lama

Jangan menjalankan server lama setelah perangkat memakai versi baru. Server lama tidak mengenal `stock_mode`, sehingga edit stok bisa terhitung dua kali. Perbaiki lewat versi baru berikutnya. Kolom dan tabel tambahan boleh dibiarkan.

## Jangan dijalankan

`prisma db push`, `prisma migrate reset`, dan `pnpm db:seed` (seed menimpa password akun `owner` dan `cashier`).
