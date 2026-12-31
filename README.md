# Asiatek POS Web App

Aplikasi Point of Sale (POS) untuk satu toko di Indonesia. Berjalan di browser desktop dan tablet, dengan data lokal (IndexedDB via Dexie) yang disinkronkan ke server saat koneksi kembali. Struk dicetak lewat print bridge ke printer thermal 58mm USB.

## Stack

- Next.js 16 (App Router), React 19, TypeScript
- Prisma dengan PostgreSQL
- Dexie (IndexedDB) untuk penyimpanan offline
- Vitest untuk unit test, Playwright untuk e2e

## Menjalankan di lokal

1. Install dependency: `pnpm install` (postinstall akan menjalankan `prisma generate`).
2. Buat file `.env` di root, minimal berisi:
   - `DATABASE_URL` ke PostgreSQL
   - `SESSION_SECRET` (string acak panjang untuk menandatangani cookie sesi)
   - `PRINT_BRIDGE_URL` (opsional, alamat print bridge)
   - `SEED_OWNER_USERNAME` dan `SEED_OWNER_PASSWORD` (opsional, untuk seed awal)
3. Terapkan schema: `pnpm exec prisma migrate deploy`.
4. Seed user awal: `pnpm db:seed`.
5. Jalankan: `pnpm dev`, lalu buka http://localhost:3000.

## Perintah penting

| Perintah | Fungsi |
|---|---|
| `pnpm dev` | Server development |
| `pnpm build` / `pnpm start` | Build dan jalankan production |
| `pnpm test` | Unit test (Vitest) |
| `pnpm test:e2e` | Test end-to-end (Playwright) |
| `pnpm test:e2e:offline` | Test offline: server dimatikan lalu dihidupkan lagi (jalankan `pnpm build` dulu) |
| `pnpm lint` | ESLint untuk kode aplikasi |
| `pnpm db:import:legacy-products` | Import produk dari data lama |

## Catatan produksi

- Database produksi sudah berisi data toko. Jangan jalankan `db:push` atau migration yang menghapus kolom atau tabel tanpa cadangan dan persetujuan.
- `.env` tidak boleh di-commit dan tidak ikut masuk image Docker (lihat `.dockerignore`).
- Deployment memakai `docker-compose.yml` atau `docker-compose.prod.yml`. `docker-compose.prod.yml` membaca alamat database dari `PROD_DATABASE_URL` di `.env` server, dan berhenti dengan pesan error bila belum diisi.
- Urutan naik versi ada di `docs/deploy-production.md`.
