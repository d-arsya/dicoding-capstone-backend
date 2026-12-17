# Tumbass SaaS API

Backend NestJS untuk SaaS operasional restoran, dengan Banyu Bening Resto sebagai tenant awal. Identity/access, staff management, konfigurasi restoran, katalog master data, meja/QR, customer ordering QR, payment Tunai/QRIS manual, settlement FEFO, snapshot HPP, fulfillment Cashier, transactional outbox, realtime invalidation, inventory/BOM foundation, koneksi PostgreSQL, health check, dan dokumentasi OpenAPI tersedia.

## Release aktif

Versi backend aktif adalah `v0.9.0`, dengan reporting Owner read-only dari transaksi `Paid`, shift, pembelian, adjustment Stock Opname, dan snapshot inventori tanpa mengklaim laba bersih atau laporan pajak resmi. Versi frontend berjalan independen; frontend `v0.8.0` memakai backend `v0.9.0` sebagai baseline minimum.

Development berikutnya menuju `v0.10.0` menambahkan customer feedback: satu review per order `Paid` dalam tenant yang sama dengan label manual oleh Admin.

Riwayat perubahan tersedia di [Changelog](CHANGELOG.md), sedangkan urutan milestone berikutnya tersedia di [Backend Release Roadmap](docs/backend-release-roadmap.md).

## Status multi-tenancy

Migration `CreateSaasTenantFoundation` mengubah konfigurasi restoran singleton menjadi tabel `tenants`, menanam dan membackfill tenant Banyu Bening, serta membuat `tenant_id` non-null pada seluruh data tenant-owned. Query, session/JWT, unique key bisnis, relasi penting, storage path, outbox, dan realtime channel membawa tenant context. Satu tenant mewakili satu bisnis/restoran; multi-outlet, billing, tenant switching lintas membership, serta impersonation belum termasuk.

Satu hostname aktif disimpan langsung pada row tenant. Tidak ada tabel `tenant_domains` pada milestone ini. Penambahan atau perpindahan custom domain diverifikasi dan dipasang manual oleh operator sebelum tenant diaktifkan. Migration sudah memiliki rehearsal otomatis, tetapi production belum boleh dinyatakan siap multi-tenant sebelum backup, migration manual, smoke test deployment, dan matriks isolasi dua tenant selesai.

Tenant staff harus diturunkan dari session/JWT yang sudah diverifikasi. Tenant guest diturunkan dari token meja atau token order. API tidak boleh mempercayai `tenant_id` bebas dari body, query, atau header sebagai bukti akses.

Kontrak ownership, resolusi tenant, kompatibilitas login, tahapan backfill, storage/realtime isolation, serta activation gate tenant kedua tersedia di [SaaS Tenancy Contract](docs/backend-saas-tenancy.md).

## Topologi aplikasi

Satu frontend codebase/build melayani tiga surface berdasarkan hostname tervalidasi:

- public customer pada `www.tumbass.my.id`;
- Platform Admin pada `admin.tumbass.my.id`;
- staff/backoffice tenant awal pada `banyubening.tumbass.my.id` atau custom domain tenant.

Backend tetap satu codebase pada `api.tumbass.my.id`. Browser production memakai relative `/api` pada setiap frontend hostname. Ingress frontend menghapus header host buatan client, menandatangani hostname, timestamp, method, dan path, lalu backend hanya menerima surface context setelah HMAC dan masa berlakunya valid. DNS record, certificate, dan pemasangan hostname pada Vercel dilakukan manual. Backend tidak memanggil DNS provider.

Platform dan tenant memakai authentication boundary serta host-only cookie yang terpisah; jangan memakai cookie `Domain=.tumbass.my.id`. Public QR memperoleh tenant dari table/order token. Tenant hostname harus cocok dengan tenant pada session, sedangkan satu Platform Admin memakai identity dari environment tanpa row user tenant. Relative API proxy wajib untuk custom domain agar authentication tidak bergantung pada third-party cookie.

## Menjalankan lokal

Untuk menjalankan seluruh sistem (Postgres, backend, layanan AI, frontend) di Docker, lihat [`docker-local/README.md`](docker-local/README.md).

Gunakan Node.js 24 dan pnpm. Salin `.env.example` menjadi `.env.local`, lalu isi `DATABASE_URL` dengan kredensial PostgreSQL **development**. Jangan commit file ini. `CORS_ORIGINS` berisi satu atau beberapa origin frontend yang dipisahkan koma.

Untuk mensimulasikan topologi production gunakan satu Vite server pada `www.tumbass.localhost:5173`, `admin.tumbass.localhost:5173`, dan `banyubening.tumbass.localhost:5173`. Proxy `/api` menandatangani dan mempertahankan host asal sebelum meneruskan request ke backend lokal.

```bash
pnpm install
pnpm start:dev
```

Backend berjalan di `http://localhost:4050`. Startup gagal jika variabel lingkungan tidak valid atau PostgreSQL tidak dapat dihubungi. Frontend lokal berjalan di `http://localhost:5173`.

| URL                                                                       | Kegunaan                                                                                                              |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/health`                                                          | Memeriksa PostgreSQL, Centrifugo, S3, Brevo, dan WAHA secara paralel; setiap dependency melaporkan statusnya sendiri. |
| `/api/v1/auth/*`                                                          | CSRF bootstrap, login, refresh rotation, logout, dan current user berbasis cookie.                                    |
| `/api/v1/staff`                                                           | Staff listing dan management sesuai hierarchy Owner → Admin → Cashier.                                                |
| `/api/v1/restaurant-config`                                               | Konfigurasi restoran dan riwayat tarif pajak milik tenant pada session.                                               |
| `/api/v1/categories` dan `/api/v1/menu-items`                             | Master kategori, menu, opsi, dan foundation upload gambar untuk Admin.                                                |
| `/api/v1/tables`                                                          | Master meja, ordering URL, dan rotasi token QR untuk Admin.                                                           |
| `/api/v1/public/tables/:token/catalog` dan `/api/v1/public/tables/:token` | Katalog dan resolusi meja publik; tenant selalu diturunkan server-side dari token meja.                               |
| `/api/v1/public/tables/:token/orders` dan `/api/v1/public/orders/:token`  | Create order idempoten dari QR meja dan tracking status publik.                                                       |
| `/api/v1/orders`                                                          | Antrean dan detail order read-only untuk Cashier.                                                                     |
| `/api/v1/orders/*/confirm-cash` dan `/api/v1/orders/*/payment-proofs/*`   | Settlement Tunai, review proof QRIS, dan akses proof private untuk Cashier.                                           |
| `/api/v1/orders/*/transition`                                             | Transisi `paid → processing → ready → delivered` oleh Cashier.                                                        |
| `/api/v1/public/orders/*/payment-proof-*`                                 | Upload/confirm proof QRIS melalui tracking token pelanggan.                                                           |
| `/api/v1/ingredients`, `/api/v1/purchases`                                | Master ingredient, draft/receive purchase, stock batch, dan ledger untuk Owner/Admin.                                 |
| `/api/v1/stock-opnames`                                                   | Penghitungan stok fisik, adjustment batch/ledger, dan riwayat tenant untuk Owner/Admin.                               |
| `/api/v1/reports`                                                         | Laporan read-only Owner: transaksi Paid, HPP tercakup, shift ditutup, pembelian, adjustment Stock Opname, dan stok.   |
| `/api/v1/menu-items/:id/recipe`                                           | BOM menu dan signed option adjustment untuk Owner/Admin.                                                              |
| `/api/v1/public/host-context`                                             | Surface hostname tervalidasi dan identitas tenant aman untuk bootstrap UI.                                            |
| `/api/v1/platform/*`                                                      | Login Platform Admin environment dan lifecycle tenant.                                                                |
| `/openapi.json`                                                           | Kontrak OpenAPI yang dihasilkan dari anotasi NestJS.                                                                  |
| `/docs`                                                                   | Dokumentasi interaktif Scalar dengan identitas Banyu Bening.                                                          |
| `/`                                                                       | Mengarahkan browser ke `/docs`.                                                                                       |

Atur `DATABASE_URL`, `CORS_ORIGINS`, secret auth, `INGRESS_SHARED_SECRET`, serta credential/session secret Platform Admin pada environment server. Jangan membuka onboarding tenant kedua sebelum migration production dan activation gate selesai.

Semua respons controller API dibungkus interceptor global. Respons sukses health memuat `status`, versi produk, commit SHA, dan map `integrations`. Error HTTP memakai bentuk yang sama dengan `success:false`, `data:{}`, `meta:null`, dan rincian error pada `error`; kode status HTTP tetap dipertahankan. Error tak terduga dikirim tanpa detail internal. Endpoint paginasi mengembalikan `PaginatedResult(items, { page, limit, total })` agar interceptor mengisi `meta`.

OpenAPI mendokumentasikan envelope yang sama untuk setiap endpoint melalui schema `success`, `data`, `meta`, dan `error`; payload feature berada di dalam `data`, bukan menggantikan envelope.

Request staf memakai cookie credentialed dan CSRF token. Origin CORS harus exact atau divalidasi dinamis terhadap apex/platform host serta slug tenant aktif; tidak boleh memakai `*`. Cookie platform dan tenant harus host-only serta berbeda nama/boundary. Frontend API client perlu mengaktifkan `withCredentials`. `S3_ENDPOINT` adalah endpoint internal untuk verifikasi object, sedangkan `S3_PUBLIC` adalah endpoint yang dipakai presigned URL browser dan boleh fallback ke endpoint internal pada development.

Validasi request berbasis Zod sudah didaftarkan secara global. Saat menambah endpoint dengan input, definisikan schema Zod pada DTO fitur dan pasang melalui `@Body({ schema })`, `@Query({ schema })`, atau `@Param({ schema })`; input tanpa schema tidak divalidasi otomatis.

## Log dan observabilitas

Backend menulis structured JSON log ke stdout melalui Pino. Setiap request HTTP mendapat `X-Request-Id` baru dan satu log akhir berisi metode, pola route, status, durasi, serta apakah koneksi terputus. Query TypeORM menghasilkan log berisi operasi SQL, sidik query (`queryFingerprint`), dan `requestId` yang sama; query gagal dan query di atas 500 ms mendapat log tambahan. Pekerjaan di luar request memakai `requestId: "background"`.

Body, header autentikasi, query string URL, parameter SQL, dan teks SQL mentah tidak dicatat. Ini mengurangi risiko bocornya kredensial atau data pelanggan, tetapi `queryFingerprint` tetap memungkinkan pencarian query berulang. Pengumpulan, retensi, dan alert log diatur pada platform deploy. Operasi yang kelak tidak melewati TypeORM, misalnya panggilan ke API eksternal, perlu mencatat log melalui `Logger` NestJS di service terkait.

## Migrasi database

TypeORM memakai migrasi eksplisit. `synchronize` dan `migrationsRun` dimatikan; startup dan health check tidak mengubah schema. Migration `CreateAuthTables` membuat users, auth sessions, dan audit logs. Migration `CreateRestaurantMasterData` membuat konfigurasi singleton, riwayat pajak efektif, kategori, menu, opsi, dan meja; migration tersebut menanam konfigurasi Banyu Bening serta tarif generik 1100 basis points. Ini adalah sejarah schema single-tenant, bukan bentuk target SaaS.

Migration `CreateSaasTenantFoundation` melakukan urutan additive tersebut: rename ke `tenants`, seed/backfill Banyu Bening, menambah `tenant_id`, memvalidasi dan menetapkannya non-null, lalu memasang index/unique/composite FK tenant-aware. Invoice counter menjadi unik per tenant dan tanggal lokal. SQL migration tetap wajib direview dan direhearsal pada database development sebelum dijalankan manual ke production.

Untuk menjaga kontrak login `{ email, password }`, milestone tenancy mempertahankan email user lowercase sebagai unique global dan mengikat satu user ke satu tenant. Dukungan satu user lintas tenant atau email yang sama pada beberapa tenant memerlukan membership serta tenant resolver baru; perubahan tersebut tidak dilakukan hanya dengan mengganti unique constraint.

Entity dan migrasi **ditulis sebagai `.ts` di `src/`**. Setelah `pnpm build`, TypeScript menghasilkan `.js` di `dist/`, sehingga pola `*.entity.js` dan `migrations/*.js` pada data source menunjuk file yang dijalankan Node.js. Perintah migrasi di bawah membangun source terlebih dahulu. Menunjuk `*.ts` tanpa runner TypeScript akan membuat proses production gagal memuat entity/migrasi.

Untuk database development, tinjau migration auth dan master data lalu jalankan:

```bash
pnpm db:migrate:local
```

Tenant dan Owner baru dibuat dari Platform Admin dalam satu transaksi. Owner pertama wajib mengganti password pada login pertama. Tidak ada SQL bootstrap akun atau tenant; database fresh dimulai tanpa tenant.

Kontrak target tenant-aware untuk master data, aturan role, lifecycle tarif, dan flow presigned WebP tercatat di [`docs/backend-master-data.md`](docs/backend-master-data.md). Kontrak customer ordering, snapshot harga, invoice harian per tenant, expiry, QRIS static configuration, dan idempotency tercatat di [`docs/backend-customer-ordering.md`](docs/backend-customer-ordering.md). Migration tidak menanam kategori, menu, atau meja demo.

Kontrak inventory, purchase receive, expiry, FEFO, BOM, dan snapshot kebutuhan bahan tercatat di [`docs/backend-inventory-bom.md`](docs/backend-inventory-bom.md). Stok belum dipotong sebelum order berstatus `Paid`.

Kontrak settlement, proof QRIS, HPP aktual, fulfillment, outbox, dan realtime tercatat di [`docs/backend-payment-pos.md`](docs/backend-payment-pos.md). Proof QRIS diverifikasi terhadap mutasi merchant/bank secara manual oleh Cashier; backend tidak memakai payment gateway.

`db:generate` membaca `.env.local` dan menghasilkan file migrasi bertimestamp di `src/database/migrations`. `db:migrate:local` menjalankan migrasi yang sudah ditinjau. Untuk environment server yang telah menyediakan variabel melalui proses, gunakan `pnpm db:migrate`; perintah ini tidak dipanggil otomatis oleh aplikasi atau workflow deploy.

Untuk mengosongkan database development sepenuhnya lalu menjalankan seluruh migration dari nol:

```bash
pnpm db:migrate:fresh:local
```

Untuk membuat data demo deterministik berbasis factory:

```bash
pnpm db:seed:local
```

Seeder hanya berjalan ketika `NODE_ENV=development` dan database memakai host loopback. Seeder mempertahankan konfigurasi tenant dan user yang sudah ada, membuat user demo yang belum ada, lalu menyegarkan data tenant Banyu Bening lainnya dalam satu transaksi. Admin dan Cashier demo memakai `banyubening.admin@tumbass.my.id` atau `banyubening.cashier@tumbass.my.id` dengan password `password`; Owner demo dibuat dengan `banyubening.owner@tumbass.my.id` hanya ketika tenant belum memiliki Owner. Data order dan inventory bersifat sintetis dan tidak boleh dipakai sebagai data operasional. Proses ini menghapus session tenant sehingga pengguna perlu login ulang.

Image Docker hanya memuat dependensi produksi dan tidak memasang `pnpm` di runner. Jika migrasi manual dijalankan dari dalam container, panggil `node ./node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js` dengan environment server yang sesuai.

## Kualitas kode

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm build
pnpm test
pnpm test:coverage
```

Tes HTTP di `test/security-boundaries.controller.e2e-spec.ts` memetakan skenario
P0 dari suite E2E mandiri: akses tanpa login ke `/auth/me`, `/orders`,
`/shifts/current`, dan `/realtime/credentials` harus 401; Owner/Admin tidak
boleh mengakses endpoint Cashier (403); Cashier yang sah boleh membaca shift;
logout tanpa CSRF harus 403 dan dengan token CSRF sah berhasil. Tes ini memakai
guard NestJS asli dengan service autentikasi dan bisnis yang diganti fixture;
verifikasi token kriptografis dan alur database tidak termasuk tes HTTP ini.

Workflow `.github/workflows/ci.yml` menjalankan lint, format, typecheck, build,
dan semua tes pada push serta pull request. Hasil tes `main` juga dipublikasikan
ke GitHub Pages di `https://d-arsya.github.io/dicoding-capstone-backend/`. PostgreSQL service di CI hanya untuk
tes dan `TEST_DATABASE_URL` menunjuk database sementara tersebut. Untuk
menjalankan tes migrasi secara lokal, set `TEST_DATABASE_URL` ke database
PostgreSQL **baru yang boleh dihapus**, lalu jalankan `pnpm test`. Helper tes
migrasi menjalankan `DROP SCHEMA public CASCADE`; jangan menunjuk database
operasional atau database development yang berisi data penting.

Tempatkan modul bisnis berikutnya dalam folder fitur di `src/`. Controller menangani HTTP, service memegang aturan bisnis, dan entity/migrasi menjelaskan data yang benar-benar dibutuhkan fitur tersebut.
