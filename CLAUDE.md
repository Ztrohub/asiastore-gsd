# Asiatek POS

POS web offline-first untuk satu toko di Indonesia (1-3 perangkat aktif). Alur kasir harus cepat, digerakkan keyboard, dan tetap jalan sampai 7 hari tanpa internet. Teks UI berbahasa Indonesia. Cara menjalankan proyek ada di `README.md`.

## Perintah

- `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm build`
- `pnpm test`: Vitest. `tests/sync/server-replay-order.spec.ts` butuh PostgreSQL hidup, test lain tidak.
- `pnpm test:e2e:offline`: Playwright, port 4174, memakai hasil `pnpm build`. Mematikan dan menghidupkan server sungguhan. Syarat databasenya sama dengan `test:e2e`.
- `pnpm test:e2e`: Playwright, port 4173. Butuh PostgreSQL yang sudah di-seed dengan user `owner` memakai password bawaan `prisma/seed.ts`. Test ini menulis transaksi, jadi arahkan `DATABASE_URL` ke database terpisah.
- PostgreSQL lokal: `docker compose up -d db` (container `asiatek-pos-db`).

## Peta kode

- `src/app/api/*`: login/sesi, pengguna, produk, supplier dan barang masuk (`inventory/stock-receipts`), sync stok, sync transaksi, sync kas, cetak struk. Semua memakai `authorizeSession()` dari `src/lib/auth/authorize.ts`.
- `src/features/{pos,inventory,cash,users,dashboard,pwa}`: UI dan hook per fitur. `src/components/ui`: primitif Base UI.
- `src/lib/offline`: database Dexie (`db.ts`), antrean sync, loop sync. `src/lib/db`: akses Prisma di server.
- `public/sw.js`: service worker tulis tangan. Naikkan `SHELL_CACHE` bila isi cache lama harus dibuang.

## Aliran data

- UI membaca dan menulis IndexedDB dulu, lalu menambah baris ke `syncQueue`. UI tidak menunggu server.
- Jenis antrean: `pos_transaction`, `inventory_product`, `inventory_mutation`, `cash_session`, `supplier`, `stock_receipt`, `stock_receipt_finance`. Baris `acked` dihapus setelah 7 hari, baris lain tidak pernah dihapus. Loop sync berjalan tiap 30 detik dan saat koneksi kembali.
- Stok dikirim sebagai delta. Server menolak duplikat lewat `id_queue`. Transaksi di-upsert lewat `id_transaksi`.
- Edit produk mengirim `stock_mode: "delta"`: server mengabaikan stoknya, dan perubahan stok dikirim sebagai `STOCK_ADJUSTMENT`. Tanpa `stock_mode` (versi aplikasi lama) stok tetap absolut. Jangan hapus jalur lama itu selama masih ada perangkat yang belum diperbarui.
- Perubahan stok lokal lewat `recordStockEvent` (`src/lib/offline/stock-events.ts`) di dalam satu transaksi Dexie bersama data induknya. Pengecualian: barang masuk (`src/lib/offline/stock-receipts.ts`).
- Barang masuk dikirim utuh, bukan sebagai mutasi. Server menghitung selisih stok dari versi yang tersimpan dalam satu transaksi database, dan versi dengan `updated_at` lebih lama diabaikan. Harga beli dan status bayar dikirim terpisah (`stock_receipt_finance`, khusus owner), jadi edit kasir tidak menyentuhnya.
- Perangkat menyimpan riwayat 90 hari (`src/lib/offline/retention.ts`). Penghapusan lokal hanya untuk data yang server nyatakan tersimpan dan tidak ada di antrean. Barang masuk yang belum lunas tetap disimpan. Tanggal lebih lama dibaca dari server saat online.
- Ada dua sesi: cookie bertanda tangan (server) dan `localSessions` (Dexie, untuk offline).
- Cetak memakai QZ Tray dari browser, atau `PRINT_BRIDGE_URL` lewat `/api/print/receipt`. Lebar struk 32 karakter.

## Aturan bisnis

- Stok boleh minus. Peringatan stok hanya bersifat lunak dan tidak boleh memblokir penjualan.
- Barang masuk menimpa stok minus: stok -5 masuk 10 menjadi 10. Kelebihannya disimpan per baris di `correction`, supaya hapus transaksi mengembalikan stok ke -5.
- Nama lain produk (`alternate_names`) hanya untuk pencarian. Transaksi dan struk memakai nama utama.
- Pencarian barang (`src/lib/search`): barang yang semua katanya cocok tampil di atas, yang hanya mirip di bawah. Angka dan ukuran (1/6, R600, 5W) harus cocok apa adanya, toleransi salah ketik hanya untuk huruf.
- Harga beli hanya boleh dilihat owner. API tidak mengirimnya ke kasir.
- Stok unit kecil dan unit besar disimpan terpisah. Penjualan unit kecil otomatis membuka unit besar bila stok kecil kurang: 3 dus 1 pcs (isi 15), jual 2 pcs, menjadi 2 dus 14 pcs. Hanya penjualan (`SALES_OUT`) yang mengonversi, termasuk tambahan qty saat edit transaksi. Aturannya di `src/lib/inventory/unit-conversion.ts`, dipakai perangkat dan server. Hapus transaksi mengembalikan pcs, tidak menutup dus lagi.
- Stok marketplace: unit kecil = (stok besar x isi + stok kecil) x persentase, unit besar = stok besar x persentase, dibulatkan ke atas.
- Stok dan harga paket diturunkan dari komponennya. `stock_effect_snapshot` mencatat efek stok saat penjualan, supaya edit/hapus transaksi tetap benar walau resep berubah.
- Diskon berupa nominal rupiah: per item dulu, lalu per transaksi. Total tidak boleh negatif.
- Qty maksimal 1 angka desimal, menerima titik atau koma. Qty paket harus bulat. Harga selalu integer rupiah.
- Transfer bank tidak dihitung sebagai kas (`counts_for_cash`).
- OWNER saja yang boleh menambah/mengubah produk dan mengelola pengguna. Kasir tetap boleh menjual, mengubah transaksi, serta mencatat, mengubah, dan menghapus barang masuk tanpa harga. Status lunas hanya diubah owner. Akun tidak dihapus, hanya dinonaktifkan.
- Transaksi dengan angka janggal tetap disimpan dan ditandai `review_reason` ("Perlu dicek"), tidak ditolak.
- Kas (`/app/kas`) berlaku untuk satu toko dan tidak pernah memblokir penjualan. Kasir tidak melihat jumlah yang seharusnya.
- Penjualan selesai setelah tersimpan lokal. Gagal cetak tidak membatalkan penjualan.
- Login ulang wajib setiap Senin, dan harus tetap bisa dilakukan offline.
- Zona waktu operasional Asia/Jakarta, format `dd-mm-yyyy hh:mm:ss`.
- Kolom `marketplace_product_id` dan `marketplace_large_product_id` sudah tidak dipakai, tetapi jangan dihapus dari database.

## Produksi

- Database produksi berisi data toko. Jangan jalankan `db push`, `migrate reset`, atau migration yang menghapus kolom/tabel. Lihat `docs/prisma-production-migrate-baseline.md`.
- Urutan naik versi ada di `docs/deploy-production.md`: migration dijalankan sebelum aplikasi baru.
- Perubahan skema memakai Prisma migration yang aman untuk data lama. Perubahan skema Dexie memakai nomor `version()` baru.

## Masalah yang diketahui

Diperiksa 2026-12-31. Hapus barisnya setelah diperbaiki.

- Komponen `NegativeStockWarning` tidak dipakai. POS memakai tanda di baris produk dan teks di dialog qty (`src/features/pos/lib/stock-warning.ts`), sesuai pilihan pemilik toko.
- Bila dua perangkat membuka kas saat sama-sama offline, ada dua kas terbuka dan penjualannya terhitung di keduanya. Tutup salah satunya.
