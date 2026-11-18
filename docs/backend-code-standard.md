# Backend Code & Architecture Standard

Status: baseline aktif sejak backend `v0.6.0`
Repository: `backend/`  
Bahasa dokumen: Bahasa Indonesia; nama kode, field, enum, dan endpoint memakai Bahasa Inggris.

## 1. Tujuan dan sumber kebenaran

Dokumen ini menjadi pedoman implementasi backend SaaS operasional restoran, dengan Banyu Bening Resto sebagai tenant awal. Dokumen ini mengatur struktur kode, kontrak API, data, security, observability, verifikasi, dependency, dan definition of done.

Sumber kebenaran dipakai dengan urutan berikut:

1. Keputusan pengguna dan keputusan operasional terbaru.
2. Kode, konfigurasi, lockfile, dan README repository.
3. Requirement dan FSD yang telah dikonfirmasi.

Jika sumber berbeda pada scope, state bisnis, alur pembayaran, atau data, konflik harus dicatat sebagai product decision. Jangan mengubah desain menjadi kontrak backend secara diam-diam.

### Fakta baseline saat ini

- Backend adalah NestJS modular monolith dengan TypeScript ESM, PostgreSQL, dan TypeORM.
- Bootstrap sudah memiliki prefix `/api/v1`, envelope response, exception filter, request ID, structured logging, Zod validation, OpenAPI, Scalar, dan explicit migration configuration.
- `synchronize` dan automatic migration saat startup harus tetap nonaktif.
- Backend `v0.6.0` memiliki identity/access, master data, customer ordering, inventory/BOM, settlement, fulfillment, outbox, Platform Admin, tenant lifecycle, serta focused test suite.
- Schema aktif sudah multi-tenant: tabel `tenants` menjadi root kepemilikan dan entity tenant-owned memiliki `tenant_id` non-null setelah backfill legacy.
- Frontend mengonsumsi `/openapi.json`, memakai envelope `{ success, data, meta, error }`, dan menghasilkan tipe API dari kontrak backend.
- `pnpm-workspace.yaml` mengatur supply-chain policy; jangan menghapus atau mengganti isinya tanpa keputusan pemilik repository.

## 2. Batas produk dan hasil cross-reference desain

### Scope aktif

Sistem diperlakukan sebagai SaaS multi-tenant:

- Tabel `tenants` menjadi root kepemilikan; setiap row domain milik tenant memiliki `tenant_id` non-null setelah backfill legacy selesai.
- Pada baseline satu tenant mewakili satu bisnis/restoran. Platform Admin adalah capability global untuk lifecycle tenant; multi-outlet, hierarchy organisasi, billing, tenant switching lintas membership, serta impersonation tetap keputusan terpisah.
- Satu frontend codebase/build melayani `www.tumbass.my.id`, `admin.tumbass.my.id`, serta subdomain/custom domain tenant. Satu backend codebase tersedia pada `api.tumbass.my.id` dan menerima request browser melalui same-origin frontend ingress bertanda tangan.
- Authenticated tenant berasal dari session/JWT tervalidasi. Public tenant berasal dari token meja/order. `tenant_id` bebas dari client tidak menjadi authorization boundary.
- Semua query, business unique constraint, idempotency record, audit log, outbox event, storage object, realtime channel, cache, scheduler, dan reporting tenant-owned harus di-scope tenant. Resolver token yang menemukan tenant sebelum context tersedia tetap global-unique.
- Cross-tenant reference harus dicegah pada application layer dan constraint database. Resource tenant lain diperlakukan tidak ditemukan agar keberadaannya tidak bocor.
- Alur inti: pelanggan memindai QR meja → memilih menu → membuat order → kasir memproses → pembayaran sah → rekap manajerial.
- Pembayaran aktif: tunai dan QRIS manual tanpa payment gateway.
- Status pembayaran harus eksplisit, server-side, idempoten, dan aman terhadap retry/concurrency.
- Role aktif per tenant: Owner, Admin, dan Cashier.
- Data primer restoran diprioritaskan; data contoh harus diberi label dan tidak boleh berisi secret atau PII.

### Keputusan produk yang masih terbuka

Standar teknis tidak mengarang keputusan berikut:

- Model self-service onboarding tenant, lifecycle delete, dan apakah user dapat memiliki membership di lebih dari satu tenant. Provisioning saat ini dilakukan Platform Admin/operator; DNS tetap manual di luar aplikasi.
- Billing/subscription, multi-outlet, impersonation, serta PostgreSQL Row Level Security sebagai defense-in-depth.
- Klasifikasi pajak dan validasi tarif.
- Detail refund dan rekonsiliasi setelah pembayaran sah.
- Daftar endpoint yang mewajibkan PIN setelah UI final.
- Prioritas implementasi stock opname, reviews, dan AI setelah foundation tenancy selesai.

## 3. Arsitektur aplikasi

Gunakan modular monolith feature-first dengan layering Nest konvensional:

```text
HTTP controller / schema validation
        ↓
Application service / authorization / transaction orchestration
        ↓
TypeORM entity + repository melalui transaction manager
        ↓
PostgreSQL dan integration adapters
```

### Struktur modul

Gunakan modul hanya ketika feature aktif atau memiliki kontrak yang jelas. Feature berada langsung di `src/<feature>/`:

```text
src/
  common/                 # envelope, error filter, integration health, transformer
  config/                 # validated environment configuration
  database/               # data source, migrations, seeder
  integrations/           # S3, Brevo, Centrifugo, WAHA, outbox
  observability/          # request context dan logging
  tenancy/                # signed ingress dan host → surface/tenant
  <feature>/              # auth, platform, staff, restaurant, catalog, tables, orders, inventory, reporting
    <feature>.module.ts
    <feature>.controller.ts     # boleh lebih dari satu controller per resource
    <sub-feature>.service.ts    # satu service per sub-feature, mis. ingredient, purchase, recipe
    <feature>.schemas.ts        # Zod request schema + inferred input type
    <feature>-response.dto.ts   # response DTO untuk OpenAPI
    <feature>-errors.ts         # error factory sebagai fungsi murni
    <feature>-mappers.ts        # entity → response sebagai fungsi murni
    <feature>-helpers.ts        # helper bersama; dependency diteruskan sebagai parameter
    entities/
```

Pecah service ketika ia mencampur beberapa use case; patokan ukuran sekitar 500 baris. Service yang tetap satu use case (misalnya Stock Opname) boleh lebih besar. Helper tanpa state ditulis sebagai fungsi murni, bukan method `private`; dependency diteruskan eksplisit, contoh `audit(authService, manager, ...)`. Service yang dipakai feature lain mempertahankan nama dan method publiknya (`InventoryService`, `CatalogService`, `OrdersService`, `PaymentService`) agar pemanggil lintas modul tidak berubah.

Reviews, notifications, dan AI ditambahkan sebagai feature module ketika scope dan acceptance criteria-nya sudah aktif. Inventory, orders, payments, outbox, dan realtime sudah tersedia serta tenant-aware pada baseline `v0.6.0`. Jangan membuat folder kosong hanya untuk mencerminkan semua layar desain.

Integration AI atau analytics wajib menerima tenant context dari backend dan hanya mengirim dataset tenant yang berwenang. Cache, embedding, vector namespace, prompt context, dan hasil model tidak boleh bercampur antar-tenant.

Aturan modul:

- Controller tipis; controller tidak menghitung total, pajak, stok, atau transition status. Controller dilarang menginjeksi `ConfigService` secara langsung untuk konfigurasi transport/cookies. Pembentukan instruksi cookie didelegasikan ke service melalui Cookie Directives pattern dan dieksekusi dengan helper murni.
- Service memegang business rule dan orchestration persistence. Pembacaan konfigurasi environment pada service wajib menggunakan strongly-typed `ConfigService<AppEnv, true>` dengan pendekatan eager di constructor guna menjamin type safety dan fail-fast validation.
- Schema request/response berada dekat feature yang memilikinya.
- Entity tidak dikirim langsung sebagai response API.
- Service tenant-owned menerima `TenantContext` dari guard/token resolver yang terpercaya. Lookup berdasarkan `id` saja dilarang; query dan mutation selalu menyertakan `tenant_id`.
- Dependency mengarah dari feature ke `common`/`integrations`, bukan antar-feature secara melingkar.
- Hindari barrel export yang menyembunyikan dependency atau menyebabkan circular import.
- Generic `BaseService`, generic repository, CQRS, dan domain event bus memerlukan justifikasi tertulis.

## 4. Aturan TypeScript dan kode

- Gunakan strict TypeScript dengan `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, dan `noImplicitReturns`. `any` dilarang (Oxlint error); jika data tidak dikenal, gunakan `unknown` lalu parse/validasi. Persempit tipe dengan pemeriksaan nyata, bukan `!`, kecuali di test.
- Variable atau parameter yang sengaja tidak dipakai diawali `_`.
- Gunakan ESM import dengan ekstensi yang konsisten dengan konfigurasi TypeScript.
- Gunakan `import type` untuk type-only import. Class yang diinjeksi melalui constructor (service, `DataSource`, `ConfigService`) tetap value import karena metadata decorator membutuhkannya; karena itu aturan lint `consistent-type-imports` tidak diaktifkan di backend.
- Pesan error untuk client berbahasa Indonesia; error code tetap `SCREAMING_SNAKE` berbahasa Inggris sebagai kontrak mesin. Validasi Zod memakai locale Indonesia (`z.config(z.locales.id())` di `main.ts`). Pesan log dan validasi environment untuk operator boleh berbahasa Inggris.
- File dan folder memakai `kebab-case`; class memakai `PascalCase`; variable/function memakai `camelCase`.
- Nama field database memakai `snake_case`; nama property TypeScript memakai `camelCase` dengan mapping eksplisit bila perlu.
- Jangan mencatat token, cookie, authorization header, PIN, request body sensitif, SQL parameter, atau raw SQL.
- Error yang dilempar harus memiliki stable machine-readable code; message aman untuk client dan tidak membocorkan detail internal.
- Komentar menjelaskan alasan/invariant, bukan mengulang isi kode.
- Formatting memakai Prettier; lint memakai Oxlint yang sudah ada. CI menjalankan `pnpm lint`, `pnpm format:check`, `pnpm typecheck` (termasuk `test/`), `pnpm build`, dan `pnpm test`.

## 5. Kontrak HTTP dan OpenAPI

### Envelope

Success:

```json
{
  "success": true,
  "data": {},
  "meta": null,
  "error": null
}
```

Error:

```json
{
  "success": false,
  "data": null,
  "meta": null,
  "error": {
    "code": "ORDER_NOT_PAYABLE",
    "message": "Pesanan belum dapat dibayar.",
    "fields": {},
    "details": {},
    "requestId": "..."
  }
}
```

`fields`, `details`, dan `requestId` bersifat optional sesuai kebutuhan. Error code memakai `UPPER_SNAKE_CASE`, stabil lintas bahasa, dan menjadi dasar mapping pesan frontend.

HTTP status harus bermakna: `400` schema/business input invalid, `401` unauthenticated, `403` unauthorized, `404` resource tidak ada, `409` conflict/idempotency/state race, `422` aturan bisnis tervalidasi tetapi tidak dapat diproses, `429` throttled, dan `5xx` untuk kegagalan internal.

### Validation

Gunakan native Nest 12 `StandardSchemaValidationPipe` dengan Zod 4. Schema request harus menjadi sumber validasi dan inferensi type. `class-validator`, Joi, dan `nestjs-zod` tidak digunakan (`nestjs-zod` juga belum mendukung Nest 12).

`@nestjs/swagger` 12 membangkitkan dokumentasi request body otomatis dari `@Body({ schema })`. Jangan menulis `@ApiBody` atau request DTO manual; keduanya tidak memengaruhi `/openapi.json` dan hanya bisa menyimpang dari schema.

Response penting juga memiliki schema atau type kontrak yang dapat direview. OpenAPI harus mencerminkan enum status, error code utama, pagination, dan nullable field secara jujur.

### Pagination

Gunakan page-limit untuk semua collection pada baseline:

```json
{
  "page": 1,
  "limit": 20,
  "total": 125,
  "totalPages": 7
}
```

`limit` default 20 dan maksimum 100. Query harus memiliki stable sort dan tie-breaker ID. Cursor pagination hanya dapat diperkenalkan sebagai endpoint khusus setelah kebutuhan volume dibuktikan.

### Idempotency

Mutation berisiko menerima `Idempotency-Key`, minimal untuk create order, payment confirmation, void, refund, shift closing, dan operasi yang mengirim integration event. Key di-scope oleh tenant, actor, dan operation, menyimpan request fingerprint serta hasil, dan mengembalikan hasil yang sama untuk retry identik. Reuse dengan payload berbeda menghasilkan conflict.

### Tenant context

- Staff request memperoleh `tenantId` dari session aktif/JWT yang sudah diverifikasi terhadap database.
- Guest request memperoleh tenant dari table token atau order tracking token; token dipetakan server-side dan tidak mengungkap tenant lain.
- Scheduled job dan outbox worker membawa `tenant_id` eksplisit pada setiap item kerja.
- Header seperti `X-Tenant-Id`, query, atau request body tidak boleh menjadi bukti akses. Jika tenant switching kelak didukung, backend memverifikasi membership lalu menerbitkan session tenant-bound baru.
- Error cross-tenant menggunakan bentuk not-found yang sama dengan ID tidak ada. Public token pada tenant inactive juga memakai not-found; login memakai kegagalan credential generik. Request authenticated dengan session yang sebelumnya valid ditolak `403 TENANT_INACTIVE`.
- Kontrak login baseline tetap `{ email, password }`; karena itu email lowercase tetap unique global dan satu user terikat ke satu tenant pada migration gate pertama. Email per-tenant atau user multi-tenant memerlukan membership serta resolver tenant eksplisit.

### Hostname dan surface context

- `www.tumbass.my.id` hanya melayani public customer. Tenant public tetap diselesaikan dari table/order token.
- `admin.tumbass.my.id` hanya melayani Platform Admin global dan namespace `/platform/*`.
- Subdomain seperti `banyubening.tumbass.my.id` atau custom domain dicocokkan dengan field `tenants.hostname` global-unique; tenant hasil hostname harus sama dengan tenant pada session staff.
- Canonical frontend host berasal dari ingress tepercaya. Ingress menghapus header host buatan client lalu menandatangani hostname, timestamp, method, dan path; forwarded host dari koneksi langsung tidak dipercaya.
- Slug lowercase menolak nilai reserved seperti `admin`, `www`, dan `api`. Unknown/inactive host tidak boleh fallback ke tenant lain.
- DNS record, custom domain, certificate, dan pemasangan hostname pada frontend hosting dikelola manual di luar aplikasi. Backend menyimpan satu hostname aktif pada row tenant dan tidak menambahkan SDK/integrasi DNS provider.
- `GET /api/v1/public/host-context` menyelesaikan original frontend host tanpa menerima hostname dari client payload. Response hanya memuat surface dan identity/branding aman, menggunakan `no-store`, serta menyamakan unknown/pending/disabled sebagai `HOST_NOT_CONFIGURED`.

## 6. Data, nominal, dan transaction boundary

### Identitas dan waktu

- Gunakan UUID v4 sebagai primary key.
- `tenants` adalah global root table dengan identity, slug dan hostname global-unique, nama restoran, kota, timezone, konfigurasi operasional, status `pending | active | inactive`, serta timestamp. Billing dan outlet tidak ditambahkan sebelum kontraknya aktif.
- Satu tenant memiliki satu hostname aktif langsung pada row `tenants`; tidak ada tabel `tenant_domains` pada milestone ini.
- Platform Admin tunggal berasal dari email dan password environment. Session platform ditandatangani, memakai cookie host-only terpisah, dan tidak memiliki row `platform_users` maupun `tenant_id`. Aksi platform tetap dicatat pada `platform_audit_logs`.
- Seluruh entity tenant-owned, termasuk users/staff, sessions, audit logs, restaurant configuration, tax rates, catalog, tables, orders, payments, inventory, idempotency, outbox, dan reporting snapshot memiliki `tenant_id`.
- Unique constraint bisnis di-scope oleh tenant, misalnya `(tenant_id, category_name)` atau `(tenant_id, invoice_date, sequence)`. Email user, table token, dan order tracking token menjadi pengecualian global-unique: email menjaga login tetap tidak ambigu, sedangkan token publik menjadi resolver tenant sebelum context tersedia.
- Untuk relasi berisiko tinggi, gunakan `UNIQUE (tenant_id, id)` pada parent dan composite foreign key `(tenant_id, parent_id)` agar database menolak cross-tenant reference.
- PostgreSQL menyimpan waktu sebagai `timestamptz` UTC.
- API mengirim ISO-8601 UTC.
- Soft delete bukan default global; gunakan `is_active` untuk master data atau aturan domain eksplisit.

### Nominal rupiah

- Simpan nominal sebagai integer/`bigint`, tanpa floating point dan tanpa Decimal.js/big.js.
- Gunakan `BigInt` untuk operasi intermediate yang dapat melampaui safe integer JavaScript.
- Serialize ke JSON number hanya setelah safe-integer check; kegagalan batas harus menjadi error konfigurasi/data, bukan silent rounding.
- Pajak memakai basis points: `tax = roundHalfUp(base * taxBps / 10000)`.
- Order menyimpan snapshot harga, diskon, pajak, dan total yang digunakan saat transaksi.

### Status

Gunakan PostgreSQL enum untuk status bisnis dan migration eksplisit untuk setiap perubahan. Perubahan nama/penghapusan enum membutuhkan migration bertahap: buat type baru, cast data, swap type, lalu hapus type lama jika aman.

Pisahkan konsep:

- `orderStatus`: lifecycle order.
- `paymentStatus`: unpaid, pending verification, paid, rejected, expired, atau status final yang disetujui.
- `fulfillmentStatus`: hanya bila proses operasional memang memerlukannya.
- cancellation/void/refund reason sebagai data terpisah, bukan status campuran.

Setiap transition harus mendefinisikan actor, precondition, HTTP error, idempotensi, audit, dan dampak reporting.

### Transaksi dan concurrency

- Semua write uang/stok memakai transaction database.
- Semua row yang dikunci atau dimutasi dalam satu transaction harus memiliki `tenant_id` yang sama dengan tenant context; mismatch menggagalkan transaksi.
- Di dalam callback transaction, gunakan manager/repository dari transaction tersebut; jangan memakai repository global.
- Payment confirmation memakai idempotency, row lock, dan audit dalam transaction yang sama.
- FEFO mengunci batch yang dipertimbangkan dan menulis konsumsi atomik.
- Jangan menganggap order berpengaruh ke pendapatan, pajak, HPP, stok, atau analitik sebelum business status yang disepakati tercapai.

## 7. Authentication, authorization, dan CSRF

### Session JWT

- Implementasi menggunakan `@nestjs/jwt` dan custom guard, bukan Passport.
- Access JWT berlaku 30 menit.
- Refresh token berlaku 7 hari, dirotasi setiap refresh, dan memiliki reuse detection.
- Simpan session server-side yang dapat direvoke.
- Satu akun hanya boleh memiliki satu active session. Login baru merevoke session sebelumnya dalam transaction.
- Guard membaca session aktif pada setiap request authenticated agar revocation berlaku segera.
- JWT claims minimal: subject, session ID, tenant ID, role, issued-at, expiry, dan token version bila diperlukan. Claim tenant tetap diverifikasi terhadap session aktif agar suspend/revocation segera berlaku.
- `GET /auth/me` mengembalikan ringkasan tenant aman yang menjadi namespace cache frontend. Login tenant inactive memakai kegagalan credential generik dan tidak membocorkan apakah email atau tenant terdaftar.
- Platform Admin memakai identity/session/capability global yang terpisah dan tidak membawa `tenant_id`. Ia tidak otomatis dapat membaca order, payment proof, PII, atau inventory tenant; aksi lifecycle tenant selalu diaudit.

### Cookie, origin, dan banyak hostname

Satu frontend build dipasang pada apex, admin host, seluruh subdomain tenant, dan custom domain. Browser production memakai relative `/api`; rewrite setiap frontend hostname meneruskan request ke satu canonical API domain. Kontrak keamanan harus menggunakan:

- `Secure`, `HttpOnly`, host-only cookie; jangan memakai `Domain=.tumbass.my.id`.
- Nama/boundary cookie Platform Admin berbeda dari cookie tenant agar credential platform tidak pernah dikirim ke subdomain tenant.
- Relative `/api` sebagai jalur browser resmi agar custom domain tidak bergantung pada third-party cookie.
- Rewrite meneruskan method/body/cookie/CSRF/request ID/`Set-Cookie`, menghapus forwarded header dari client, menulis canonical original host, dan menonaktifkan cache `/api/*`.
- Exact/dynamic allowlist origin hanya bila direct cross-origin API benar-benar dibutuhkan; origin harus berasal dari public/platform config atau `hostname` tenant aktif, tidak memakai `*` maupun wildcard credentialed origin.
- `X-CSRF-Token` pada seluruh state-changing request.
- Validasi `Origin` dan canonical host harus cocok dengan surface/session yang digunakan.
- CSRF double-submit token dikembalikan melalui response body bila frontend tidak dapat membaca cookie backend.
- Acceptance test mencakup login platform di `admin.tumbass.my.id`, login tenant di dua hostname berbeda, dan penolakan credential pada hostname yang salah.
- Acceptance test juga mencakup satu custom domain, host unknown/pending, serta original host spoofing dari koneksi yang tidak melewati trusted proxy.

Canonical `api.tumbass.my.id` tetap tersedia untuk health, OpenAPI, server-to-server, dan diagnostics. Direct browser authentication ke origin tersebut bukan fallback custom domain. S3 presigned request dan Centrifugo yang diakses langsung memerlukan exact origin onboarding manual untuk setiap custom domain, atau proxy platform pada implementasi berikutnya.

### PIN step-up

Endpoint yang memerlukan PIN ditandai secara eksplisit, misalnya dengan policy/decorator `@RequirePin()`. Daftar endpoint menunggu desain UI final dan keputusan operasional. PIN dikirim melalui `X-Action-Pin`, selalu melalui HTTPS, tidak disimpan, dan wajib diredaksi di logger/proxy yang berada dalam kendali aplikasi.

Rate limit diterapkan minimal per account/session dan IP. Kegagalan menghasilkan `429` dan `Retry-After`; standar saat ini tidak menetapkan hard account lockout.

## 8. Async, outbox, realtime, dan integrations

Transactional outbox dan dispatcher untuk invalidation order/payment diperkenalkan pada `v0.5.0` dan dibuat tenant-aware pada `v0.6.0`. `GET /api/v1/health` memeriksa PostgreSQL, Centrifugo, S3, Brevo, dan WAHA secara on-demand dan paralel tanpa periodic polling. PostgreSQL diperlakukan sebagai dependency eksternal bernama `database`, sejajar dengan provider lain. Status utama `ok` menyatakan proses API hidup; setiap dependency melaporkan `up`, `down`, atau `disabled` secara independen dan kegagalan salah satunya tidak mengubah respons menjadi `503`.

Ketika email, Centrifugo, atau WAHA dipicu oleh event bisnis nyata, gunakan `integration_outbox` yang ditulis dalam transaction domain. Outbox tersebut harus memiliki `tenant_id`, event type, aggregate reference, payload teredaksi, status, attempts, next-attempt time, dan last error yang aman.

Implementasi outbox tidak boleh diganti atau diperluas memakai BullMQ, pg-boss, Redis, atau job queue framework tanpa keputusan arsitektur baru. Dispatcher harus:

- menggunakan `FOR UPDATE SKIP LOCKED`;
- memiliki retry/backoff dan dead-letter atau terminal failure state;
- idempoten terhadap duplicate delivery;
- tidak memblokir request utama;
- dapat dipindahkan ke process terpisah jika volume terbukti membutuhkannya.

`@nestjs/schedule` digunakan untuk dispatcher/sweeper yang sudah memiliki producer domain, bukan untuk polling health.

Centrifugo hanya menjadi delivery channel. REST tetap sumber kebenaran. Channel staff dan order harus tenant-scoped; authorization token hanya memberi akses ke channel tenant aktif. Event realtime memuat event ID/type, tenant-safe resource ID, dan version atau updated-at; tidak memuat PII, token, atau URL private.

S3 proof storage harus private, memakai prefix `tenants/{tenantId}/...`, menggunakan presigned upload/download, membatasi MIME/ukuran, memverifikasi magic bytes, dan tidak mengekspos object key mentah ke client. Object key dari client tidak dipercaya; confirm, download, replace, dan delete selalu memeriksa database ownership serta prefix tenant sebelum operasi.

## 9. Observability

- Pertahankan `X-Request-Id` dari ingress sampai log dan error envelope.
- Sertakan tenant ID yang sudah tervalidasi pada structured context agar operasi dapat diaudit, tetapi jangan menerima nilai tenant mentah dari client sebagai log context tepercaya.
- Gunakan `nestjs-pino`, Pino, dan `pino-http` untuk structured JSON logging.
- Redact `authorization`, cookies, `X-Action-Pin`, `X-CSRF-Token`, request body sensitif, query sensitif, SQL parameters, dan raw SQL.
- Log route template dan status, bukan raw URL dengan query.
- `pino-pretty` hanya untuk development.
- Jangan log proof pembayaran, password, PIN, access token, refresh token, atau PII yang tidak diperlukan.
- Error internal menyimpan correlation ID; detail stack hanya pada server log yang terproteksi.

## 10. Dependency standard

### Dependency yang dipilih

Production:

- `@nestjs/jwt` — JWT signing dan verification.
- `@nestjs/schedule` — scheduled sweep/outbox polling.
- `@nestjs/throttler` — baseline request throttling.
- `cookie-parser` — parsing cookie pada Express.
- `bcrypt` — password/PIN hashing.
- `csrf-csrf` — double-submit CSRF support.
- `helmet` — security headers untuk API.
- `nestjs-pino`, `pino`, `pino-http` — structured redacted logging.
- `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` — private S3 dan presigned URL.
- `file-type` — validasi magic bytes upload.
- `@getbrevo/brevo` — official Brevo SDK untuk transactional email REST API.

Development:

- `@types/cookie-parser`, `@types/bcrypt` — type declarations.
- `pino-pretty` — local log formatting.

### Alternatif dan trade-off

| Area       | Dipilih                    | Alternatif                               | Alasan dan trade-off                                                                                                                                                      |
| ---------- | -------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Validation | Native Nest Zod            | class-validator, Joi                     | Zod sudah tersedia, schema/type inference kuat, dan selaras dengan StandardSchemaValidationPipe; class-validator dekorator-heavy, Joi menambah schema/runtime separation. |
| Auth       | @nestjs/jwt + custom guard | Passport, server session                 | Custom guard memberi kontrol session/revocation; Passport lebih luas tetapi menambah abstraction.                                                                         |
| Hashing    | bcrypt                     | Argon2, scrypt                           | bcrypt sesuai keputusan saat ini dan ekosistem stabil; Argon2 lebih modern tetapi memerlukan keputusan migrasi/operasional baru.                                          |
| Logging    | Pino                       | Nest ConsoleLogger, Winston              | Pino cepat dan structured; wajib disertai redaction ketat.                                                                                                                |
| CSRF       | csrf-csrf                  | Synchronizer token custom, SameSite-only | Double-submit cocok untuk JWT cookie; SameSite-only tidak cukup untuk direct cross-site.                                                                                  |
| Realtime   | Centrifugo HTTP API        | Nest WebSocket, SSE                      | Delivery dan scaling dipisahkan dari API; REST tetap sumber kebenaran.                                                                                                    |
| Background | Schedule + outbox          | BullMQ, pg-boss                          | Tidak perlu Redis/queue untuk baseline; outbox memberi durability dan retry terkontrol.                                                                                   |
| Storage    | AWS SDK S3                 | SDK vendor khusus, public upload         | S3 API dan presign mendukung private object serta kontrol akses server-side.                                                                                              |
| Money      | Integer/BigInt native      | Decimal.js, big.js                       | Menghindari floating-point; membutuhkan safe-integer boundary dan aturan rounding eksplisit.                                                                              |
| Email      | Brevo SDK + REST API       | SMTP relay, custom fetch                 | API memberi typed request dan provider response tanpa koneksi SMTP; retry bisnis tetap dilakukan melalui outbox.                                                          |

Dependency version range mengikuti gaya manifest saat ini dan lockfile wajib digunakan. Jangan menambah dependency hanya untuk abstraksi yang belum memiliki consumer nyata.

## 11. Standar verifikasi

Milestone `0.1.0` memasang Vitest, Supertest, `@nestjs/testing`, dan coverage provider. Suite berkembang sampai `v0.6.0` untuk auth, tenancy, Platform Admin, staff, master data, ordering, inventory/BOM, payment, fulfillment, outbox, dan realtime. Test database memakai PostgreSQL service di CI dan test-only fixture; tidak ada seeder runtime atau Testcontainers.

Verifikasi minimum untuk setiap perubahan adalah lint, format check, build, serta smoke test terfokus terhadap perilaku yang diubah. Perubahan kontrak API juga wajib diperiksa melalui OpenAPI. Perubahan entity tetap memerlukan migration eksplisit yang ditinjau sebelum dijalankan.

Coverage auth tidak menggantikan UAT browser untuk cookie cross-site. Sebelum aturan bisnis berisiko tinggi seperti uang, stok, idempotensi, atau concurrency diimplementasikan, test suite domain dan concurrency harus diperluas.

## 12. Quality gates dan definition of done

Sebelum feature dianggap siap:

```bash
pnpm lint
pnpm format:check
pnpm build
```

Feature yang mengubah entity wajib memiliki migration eksplisit dan migration smoke test. Migration tenancy juga wajib diuji pada database kosong dan database legacy berisi data, termasuk pemeriksaan null/orphan serta rollback atau recovery plan. Feature yang mengubah API wajib memperbarui OpenAPI dan menghasilkan tipe frontend melalui workflow `pnpm api:types`; generated frontend type tidak diedit manual.

Setiap endpoint tenant-owned wajib memiliki negative isolation test: credential/token tenant A tidak dapat membaca, mengubah, menebak, subscribe, atau memperoleh asset tenant B. Test mencakup ID langsung, pagination/filter, token publik, idempotency replay, realtime channel, dan presigned object bila relevan.

Deployment trigger belum dikunci oleh owner, tetapi seluruh quality gate di atas harus tersedia sebelum deployment production. CI harus memakai frozen lockfile.

## 13. Urutan vertical slice yang disarankan

1. Tambahkan `tenants` dengan slug dan migration/backfill seluruh schema legacy ke tenant Banyu Bening.
2. Tambahkan hostname resolver untuk apex public, Platform Admin, dan tenant subdomain; bind auth/session/cookie/CSRF ke surface yang benar.
3. Bind tenant auth session, guard, request context, audit, dan repository query ke tenant; tambahkan cross-tenant negative tests.
4. Tambahkan Platform Admin identity/capability serta lifecycle tenant yang diaudit tanpa akses operasional implisit.
5. Migrasikan master data, QR/public tokens, orders, payments, inventory, outbox, realtime, dan storage menjadi tenant-aware tanpa mengubah hasil bisnis tenant awal.
6. Verifikasi catalog/menu, table QR session, order/payment/reporting, outbox, asset, dan cache isolation per tenant.
7. Tambahkan billing, multi-outlet, tenant switching, impersonation, self-service signup, reviews, dan AI hanya setelah scope serta acceptance criteria dikonfirmasi.

## 14. Checklist implementer

- [ ] Feature memiliki module boundary dan owner business rule.
- [ ] Tenant context berasal dari session/token terpercaya; seluruh query, constraint, dan side effect tenant-owned ter-scope dengan benar.
- [ ] Canonical hostname memilih surface yang benar; platform session tidak berlaku di tenant host dan tenant session tidak berlaku di platform/tenant lain.
- [ ] DNS/certificate tetap external/manual; aplikasi tidak memiliki side effect ke provider DNS.
- [ ] Negative isolation test membuktikan tenant lain tidak dapat membaca, memutasi, subscribe, atau memperoleh asset.
- [ ] Request schema Zod dan OpenAPI tersedia.
- [ ] Error code, status HTTP, dan envelope terdokumentasi.
- [ ] Authorization dan PIN policy eksplisit bila diperlukan.
- [ ] Transaction boundary, idempotency, lock, retry, dan audit ditentukan.
- [ ] Nominal memakai integer dan snapshot historis.
- [ ] Migration eksplisit sudah direview.
- [ ] Log tidak mengandung secret, PII berlebihan, body sensitif, atau raw SQL.
- [ ] Loading, success, empty, failure, retry, dan concurrency case diverifikasi sesuai risiko perubahan.
- [ ] `pnpm lint`, `pnpm format:check`, dan `pnpm build` lulus.
