# Banyu Bening SaaS API

Backend NestJS untuk SaaS operasional restoran, dengan Banyu Bening Resto sebagai tenant awal. Identity/access, staff management, konfigurasi restoran, katalog master data, meja/QR, customer ordering QR, payment Tunai/QRIS manual, settlement FEFO, snapshot HPP, fulfillment Cashier, transactional outbox, realtime invalidation, inventory/BOM foundation, koneksi PostgreSQL, health check, dan dokumentasi OpenAPI tersedia.

## Status multi-tenancy

Produk sekarang diposisikan sebagai SaaS multi-tenant. Namun code dan migration sampai `v0.5.0` masih baseline single-tenant: `restaurant_config` masih singleton dan entity domain belum memiliki `tenant_id`. Deployment saat ini **belum aman dipakai bersama oleh beberapa tenant**.

Milestone berikutnya harus membuat tabel `tenants` dan `tenant_domains`, membuat tenant awal Banyu Bening, melakukan backfill `tenant_id` pada seluruh data legacy, menambahkan index/unique/composite foreign key tenant-aware, mengikat session ke tenant, dan menambah negative isolation test sebelum constraint menjadi non-null. Pada baseline, satu tenant mewakili satu bisnis/restoran. Platform Admin global dan tenant lifecycle termasuk scope; multi-outlet, billing, tenant switching lintas membership, serta impersonation belum termasuk.

Tenant staff harus diturunkan dari session/JWT yang sudah diverifikasi. Tenant guest diturunkan dari token meja atau token order. API tidak boleh mempercayai `tenant_id` bebas dari body, query, atau header sebagai bukti akses.

Roadmap capability dan aturan release backend tersedia di [Backend Release Roadmap](docs/backend-release-roadmap.md). Satu versi adalah satu milestone dan dapat terdiri dari banyak commit.

Kontrak ownership, resolusi tenant, kompatibilitas login, tahapan backfill, storage/realtime isolation, serta activation gate tenant kedua tersedia di [SaaS Tenancy Contract](docs/backend-saas-tenancy.md).

## Topologi aplikasi

Satu frontend codebase/build melayani tiga surface berdasarkan hostname tervalidasi:

- public customer pada apex seperti `apps.com`;
- Platform Admin pada `admin.apps.com`;
- staff/backoffice tenant pada `{tenantSlug}.apps.com` atau custom domain tenant.

Backend tetap satu codebase pada canonical domain seperti `api.apps.com`. Browser production memakai relative `/api` pada setiap frontend hostname; same-origin rewrite meneruskan request ke canonical API. DNS record, wildcard/custom hostname, certificate, dan pemasangan domain pada hosting menjadi tanggung jawab operator di luar aplikasi dan dilakukan manual. Backend tidak memanggil DNS provider. Slug dan mapping `tenant_domains` disimpan aplikasi, sedangkan original frontend host hanya dipercaya dari reverse proxy yang dikonfigurasi.

Platform dan tenant memakai authentication boundary serta host-only cookie yang terpisah; jangan memakai cookie `Domain=.apps.com`. Public QR pada apex memperoleh tenant dari table/order token. Tenant hostname harus cocok dengan tenant pada session, sedangkan Platform Admin memakai identity/capability global tanpa `tenant_id`. Relative API rewrite wajib untuk custom domain agar authentication tidak bergantung pada third-party cookie.

## Menjalankan lokal

Gunakan Node.js 24 dan pnpm. Salin `.env.example` menjadi `.env.local`, lalu isi `DATABASE_URL` dengan kredensial PostgreSQL **development**. Jangan commit file ini. `CORS_ORIGINS` berisi satu atau beberapa origin frontend yang dipisahkan koma.

Untuk mensimulasikan topologi production gunakan `apps.localhost:5173`, `admin.apps.localhost:5173`, dan `banyu.apps.localhost:5173` pada satu Vite server dengan proxy `/api` ke backend. Gunakan `lvh.me` atau hostname `.test` pada hosts file bila nested localhost tidak didukung.

```bash
pnpm install
pnpm start:dev
```

Backend berjalan di `http://localhost:4050`. Startup gagal jika variabel lingkungan tidak valid atau PostgreSQL tidak dapat dihubungi. Frontend lokal berjalan di `http://localhost:5173`.

| URL                                                                      | Kegunaan                                                                                                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/health`                                                         | Memeriksa PostgreSQL, Centrifugo, S3, Brevo, dan WAHA secara paralel; setiap dependency melaporkan statusnya sendiri.                       |
| `/api/v1/auth/*`                                                         | CSRF bootstrap, login, refresh rotation, logout, dan current user berbasis cookie.                                                          |
| `/api/v1/staff`                                                          | Staff listing dan management sesuai hierarchy Owner → Admin → Cashier.                                                                      |
| `/api/v1/restaurant-config`                                              | Konfigurasi restoran dan riwayat tarif pajak; saat ini singleton dan harus dimigrasikan menjadi per-tenant.                                 |
| `/api/v1/categories` dan `/api/v1/menu-items`                            | Master kategori, menu, opsi, dan foundation upload gambar untuk Admin.                                                                      |
| `/api/v1/tables`                                                         | Master meja, ordering URL, dan rotasi token QR untuk Admin.                                                                                 |
| `/api/v1/public/catalog` dan `/api/v1/public/tables/:token`              | Public catalog legacy dan resolusi meja tanpa autentikasi; catalog global wajib dimigrasikan ke resolver tenant sebelum tenant kedua aktif. |
| `/api/v1/public/tables/:token/orders` dan `/api/v1/public/orders/:token` | Create order idempoten dari QR meja dan tracking status publik.                                                                             |
| `/api/v1/orders`                                                         | Antrean dan detail order read-only untuk Cashier.                                                                                           |
| `/api/v1/orders/*/confirm-cash` dan `/api/v1/orders/*/payment-proofs/*`  | Settlement Tunai, review proof QRIS, dan akses proof private untuk Cashier.                                                                 |
| `/api/v1/orders/*/transition`                                            | Transisi `paid → processing → ready → delivered` oleh Cashier.                                                                              |
| `/api/v1/public/orders/*/payment-proof-*`                                | Upload/confirm proof QRIS melalui tracking token pelanggan.                                                                                 |
| `/api/v1/ingredients`, `/api/v1/purchases`                               | Master ingredient, draft/receive purchase, stock batch, dan ledger untuk Owner/Admin.                                                       |
| `/api/v1/menu-items/:id/recipe`                                          | BOM menu dan signed option adjustment untuk Owner/Admin.                                                                                    |
| `/openapi.json`                                                          | Kontrak OpenAPI yang dihasilkan dari anotasi NestJS.                                                                                        |
| `/docs`                                                                  | Dokumentasi interaktif Scalar dengan identitas Banyu Bening.                                                                                |
| `/`                                                                      | Mengarahkan browser ke `/docs`.                                                                                                             |

URL tersebut tersedia juga di produksi. Atur `DATABASE_URL`, `CORS_ORIGINS`, dan secret auth pada environment server sebelum mendorong perubahan ke branch yang memicu deploy. Workflow deploy yang ada tidak mengatur variabel aplikasi ini. Jangan membuka onboarding tenant kedua pada deployment yang sama sebelum milestone isolasi tenant selesai.

Semua respons controller API dibungkus interceptor global. Respons sukses health memuat `status`, versi produk, commit SHA, dan map `integrations`. Error HTTP memakai bentuk yang sama dengan `success:false`, `data:{}`, `meta:null`, dan rincian error pada `error`; kode status HTTP tetap dipertahankan. Error tak terduga dikirim tanpa detail internal. Endpoint paginasi mengembalikan `PaginatedResult(items, { page, limit, total })` agar interceptor mengisi `meta`.

OpenAPI mendokumentasikan envelope yang sama untuk setiap endpoint melalui schema `success`, `data`, `meta`, dan `error`; payload feature berada di dalam `data`, bukan menggantikan envelope.

Request staf memakai cookie credentialed dan CSRF token. Origin CORS harus exact atau divalidasi dinamis terhadap apex/platform host serta slug tenant aktif; tidak boleh memakai `*`. Cookie platform dan tenant harus host-only serta berbeda nama/boundary. Frontend API client perlu mengaktifkan `withCredentials`. `S3_ENDPOINT` adalah endpoint internal untuk verifikasi object, sedangkan `S3_PUBLIC` adalah endpoint yang dipakai presigned URL browser dan boleh fallback ke endpoint internal pada development.

Validasi request berbasis Zod sudah didaftarkan secara global. Saat menambah endpoint dengan input, definisikan schema Zod pada DTO fitur dan pasang melalui `@Body({ schema })`, `@Query({ schema })`, atau `@Param({ schema })`; input tanpa schema tidak divalidasi otomatis.

## Log dan observabilitas

Backend menulis structured JSON log ke stdout melalui Pino. Setiap request HTTP mendapat `X-Request-Id` baru dan satu log akhir berisi metode, pola route, status, durasi, serta apakah koneksi terputus. Query TypeORM menghasilkan log berisi operasi SQL, sidik query (`queryFingerprint`), dan `requestId` yang sama; query gagal dan query di atas 500 ms mendapat log tambahan. Pekerjaan di luar request memakai `requestId: "background"`.

Body, header autentikasi, query string URL, parameter SQL, dan teks SQL mentah tidak dicatat. Ini mengurangi risiko bocornya kredensial atau data pelanggan, tetapi `queryFingerprint` tetap memungkinkan pencarian query berulang. Pengumpulan, retensi, dan alert log diatur pada platform deploy. Operasi yang kelak tidak melewati TypeORM, misalnya panggilan ke API eksternal, perlu mencatat log melalui `Logger` NestJS di service terkait.

## Migrasi database

TypeORM memakai migrasi eksplisit. `synchronize` dan `migrationsRun` dimatikan; startup dan health check tidak mengubah schema. Migration `CreateAuthTables` membuat users, auth sessions, dan audit logs. Migration `CreateRestaurantMasterData` membuat konfigurasi singleton, riwayat pajak efektif, kategori, menu, opsi, dan meja; migration tersebut menanam konfigurasi Banyu Bening serta tarif generik 1100 basis points. Ini adalah sejarah schema single-tenant, bukan bentuk target SaaS.

Migration tenancy berikutnya harus additive dan bertahap: buat `tenants`, seed/backfill tenant Banyu Bening untuk row legacy, tambahkan `tenant_id` nullable, backfill serta validasi orphan, buat index/unique/composite FK tenant-aware, lalu ubah menjadi non-null. Invoice counter harus unik per tenant dan tanggal lokal; audit, idempotency, outbox, storage object, realtime channel, serta scheduled job juga harus membawa tenant context. SQL migration wajib direview dan direhearsal pada database kosong serta salinan development berisi data.

Untuk menjaga kontrak login `{ email, password }`, milestone tenancy mempertahankan email user lowercase sebagai unique global dan mengikat satu user ke satu tenant. Dukungan satu user lintas tenant atau email yang sama pada beberapa tenant memerlukan membership serta tenant resolver baru; perubahan tersebut tidak dilakukan hanya dengan mengganti unique constraint.

Entity dan migrasi **ditulis sebagai `.ts` di `src/`**. Setelah `pnpm build`, TypeScript menghasilkan `.js` di `dist/`, sehingga pola `*.entity.js` dan `migrations/*.js` pada data source menunjuk file yang dijalankan Node.js. Perintah migrasi di bawah membangun source terlebih dahulu. Menunjuk `*.ts` tanpa runner TypeScript akan membuat proses production gagal memuat entity/migrasi.

Untuk database development, tinjau migration auth dan master data lalu jalankan:

```bash
pnpm db:migrate:local
```

Setelah migration berhasil, jalankan [`docs/auth-bootstrap.sql`](docs/auth-bootstrap.sql) secara manual untuk membuat tiga akun awal. Credential di dalam file diketahui dan tidak boleh diperlakukan sebagai secret production. Setelah migration tenancy dibuat, bootstrap harus mengikat akun awal hanya ke tenant Banyu Bening dan tidak boleh menjadi bootstrap global untuk tenant lain.

Kontrak target tenant-aware untuk master data, aturan role, lifecycle tarif, dan flow presigned WebP tercatat di [`docs/backend-master-data.md`](docs/backend-master-data.md). Kontrak customer ordering, snapshot harga, invoice harian per tenant, expiry, QRIS static configuration, dan idempotency tercatat di [`docs/backend-customer-ordering.md`](docs/backend-customer-ordering.md). Migration tidak menanam kategori, menu, atau meja demo.

Kontrak inventory, purchase receive, expiry, FEFO, BOM, dan snapshot kebutuhan bahan tercatat di [`docs/backend-inventory-bom.md`](docs/backend-inventory-bom.md). Stok belum dipotong sebelum order berstatus `Paid`.

Kontrak settlement, proof QRIS, HPP aktual, fulfillment, outbox, dan realtime tercatat di [`docs/backend-payment-pos.md`](docs/backend-payment-pos.md). Proof QRIS diverifikasi terhadap mutasi merchant/bank secara manual oleh Cashier; backend tidak memakai payment gateway.

`db:generate` membaca `.env.local` dan menghasilkan file migrasi bertimestamp di `src/database/migrations`. `db:migrate:local` menjalankan migrasi yang sudah ditinjau. Untuk environment server yang telah menyediakan variabel melalui proses, gunakan `pnpm db:migrate`; perintah ini tidak dipanggil otomatis oleh aplikasi atau workflow deploy.

Image Docker hanya memuat dependensi produksi dan tidak memasang `pnpm` di runner. Jika migrasi manual dijalankan dari dalam container, panggil `node ./node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js` dengan environment server yang sesuai.

## Kualitas kode

```bash
pnpm lint
pnpm format:check
pnpm build
pnpm test
pnpm test:coverage
```

Tempatkan modul bisnis berikutnya dalam folder fitur di `src/`. Controller menangani HTTP, service memegang aturan bisnis, dan entity/migrasi menjelaskan data yang benar-benar dibutuhkan fitur tersebut.
