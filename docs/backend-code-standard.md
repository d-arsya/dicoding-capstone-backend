# Backend Code & Architecture Standard

Status: draft teknis yang siap menjadi baseline implementasi backend  
Repository: `backend/`  
Bahasa dokumen: Bahasa Indonesia; nama kode, field, enum, dan endpoint memakai Bahasa Inggris.

## 1. Tujuan dan sumber kebenaran

Dokumen ini menjadi pedoman implementasi backend Banyu Bening Resto. Dokumen ini mengatur struktur kode, kontrak API, data, security, observability, verifikasi, dependency, dan definition of done.

Sumber kebenaran dipakai dengan urutan berikut:

1. Keputusan pengguna dan keputusan operasional terbaru.
2. Kode, konfigurasi, lockfile, dan README repository.
3. Requirement dan FSD yang telah dikonfirmasi.

Jika sumber berbeda pada scope, state bisnis, alur pembayaran, atau data, konflik harus dicatat sebagai product decision. Jangan mengubah desain menjadi kontrak backend secara diam-diam.

### Fakta baseline saat ini

- Backend adalah NestJS modular monolith dengan TypeScript ESM, PostgreSQL, dan TypeORM.
- Bootstrap sudah memiliki prefix `/api/v1`, envelope response, exception filter, request ID, structured logging, Zod validation, OpenAPI, Scalar, dan explicit migration configuration.
- `synchronize` dan automatic migration saat startup harus tetap nonaktif.
- Backend belum memiliki modul domain, entity bisnis, authentication, atau test suite business feature.
- Frontend mengonsumsi `/openapi.json`, memakai envelope `{ success, data, meta, error }`, dan menghasilkan tipe API dari kontrak backend.
- `pnpm-workspace.yaml` adalah file untracked yang sudah ada sebelum pekerjaan ini; jangan menghapus atau mengganti isinya tanpa keputusan pemilik repository.

## 2. Batas produk dan hasil cross-reference desain

### Scope aktif

Sistem diperlakukan sebagai aplikasi untuk satu restoran:

- Tidak ada `tenant_id`, multi-outlet, Platform Admin, atau isolasi SaaS.
- Alur inti: pelanggan memindai QR meja → memilih menu → membuat order → kasir memproses → pembayaran sah → rekap manajerial.
- Pembayaran aktif: tunai dan QRIS manual tanpa payment gateway.
- Status pembayaran harus eksplisit, server-side, idempoten, dan aman terhadap retry/concurrency.
- Role aktif: Owner, Admin, dan Cashier.
- Data primer restoran diprioritaskan; data contoh harus diberi label dan tidak boleh berisi secret atau PII.

### Keputusan produk yang masih terbuka

Standar teknis tidak mengarang keputusan berikut:

- Sumber pemeriksaan bukti QRIS, aturan reject/retry, dan retention proof.
- Klasifikasi pajak dan validasi tarif.
- Detail refund dan rekonsiliasi setelah pembayaran sah.
- Daftar endpoint yang mewajibkan PIN setelah UI final.
- Prioritas implementasi inventory, BOM, FEFO, stock opname, reviews, realtime, dan AI.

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

Gunakan modul hanya ketika feature aktif atau memiliki kontrak yang jelas. Bentuk awal yang disarankan:

```text
src/
  common/                 # error, request context, pagination, money, security helpers
  config/                 # validated environment configuration
  database/               # data source, migrations, transaction helpers
  integrations/           # S3, Brevo, Centrifugo, AI gateway adapters
  modules/
    auth/
    catalog/
    tables/
    orders/
    payments/
    cashier/
    reporting/
```

Inventory, reviews, notifications, dan AI ditambahkan sebagai feature module ketika scope dan acceptance criteria-nya sudah aktif. Jangan membuat folder kosong hanya untuk mencerminkan semua layar desain.

Aturan modul:

- Controller tipis; controller tidak menghitung total, pajak, stok, atau transition status.
- Service memegang business rule dan orchestration persistence.
- Schema request/response berada dekat feature yang memilikinya.
- Entity tidak dikirim langsung sebagai response API.
- Dependency mengarah dari feature ke `common`/`integrations`, bukan antar-feature secara melingkar.
- Hindari barrel export yang menyembunyikan dependency atau menyebabkan circular import.
- Generic `BaseService`, generic repository, CQRS, dan domain event bus memerlukan justifikasi tertulis.

## 4. Aturan TypeScript dan kode

- Gunakan strict TypeScript; jangan menambah `any` baru. Jika data tidak dikenal, gunakan `unknown` lalu parse/validasi.
- Gunakan ESM import dengan ekstensi yang konsisten dengan konfigurasi TypeScript.
- Gunakan `import type` untuk type-only import.
- File dan folder memakai `kebab-case`; class memakai `PascalCase`; variable/function memakai `camelCase`.
- Nama field database memakai `snake_case`; nama property TypeScript memakai `camelCase` dengan mapping eksplisit bila perlu.
- Jangan mencatat token, cookie, authorization header, PIN, request body sensitif, SQL parameter, atau raw SQL.
- Error yang dilempar harus memiliki stable machine-readable code; message aman untuk client dan tidak membocorkan detail internal.
- Komentar menjelaskan alasan/invariant, bukan mengulang isi kode.
- Formatting memakai Prettier; lint memakai Oxlint yang sudah ada.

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

Gunakan native Nest 12 `StandardSchemaValidationPipe` dengan Zod 4. Schema request harus menjadi sumber validasi dan inferensi type. `class-validator`, Joi, dan `nestjs-zod` tidak digunakan.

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

Mutation berisiko menerima `Idempotency-Key`, minimal untuk create order, payment confirmation, void, refund, shift closing, dan operasi yang mengirim integration event. Key di-scope oleh actor dan operation, menyimpan request fingerprint serta hasil, dan mengembalikan hasil yang sama untuk retry identik. Reuse dengan payload berbeda menghasilkan conflict.

## 6. Data, nominal, dan transaction boundary

### Identitas dan waktu

- Gunakan UUID v4 sebagai primary key.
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

- `orderStatus__: lifecycle order.
- `paymentStatus__: unpaid, pending verification, paid, rejected, expired, atau status final yang disetujui.
- `fulfillmentStatus__: hanya bila proses operasional memang memerlukannya.
- cancellation/void/refund reason sebagai data terpisah, bukan status campuran.

Setiap transition harus mendefinisikan actor, precondition, HTTP error, idempotensi, audit, dan dampak reporting.

### Transaksi dan concurrency

- Semua write uang/stok memakai transaction database.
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
- JWT claims minimal: subject, session ID, role, issued-at, expiry, dan token version bila diperlukan.

### Cookie dan direct cross-site deployment

Frontend yang tetap berada di `*.vercel.app` dan API di `arsyadkamaluddin.com` adalah cross-site. Kontrak deployment harus menggunakan:

- `Secure`, `HttpOnly`, `SameSite=None`, host-only cookie.
- `credentials: include` di browser dan credentials enabled di CORS.
- Exact allowlist origin; tidak memakai `*`.
- `X-CSRF-Token` pada seluruh state-changing request.
- CSRF double-submit token yang dikembalikan melalui response body karena frontend tidak dapat membaca cookie API domain.
- Acceptance test pada browser target dengan third-party cookies diaktifkan dan diblokir.

Third-party cookie restriction dapat membuat direct cross-site authentication gagal walaupun CORS benar. Fallback resmi adalah Vercel rewrite same-origin atau custom subdomain under the same registrable domain.

### PIN step-up

Endpoint yang memerlukan PIN ditandai secara eksplisit, misalnya dengan policy/decorator `@RequirePin()`. Daftar endpoint menunggu desain UI final dan keputusan operasional. PIN dikirim melalui `X-Action-Pin`, selalu melalui HTTPS, tidak disimpan, dan wajib diredaksi di logger/proxy yang berada dalam kendali aplikasi.

Rate limit diterapkan minimal per account/session dan IP. Kegagalan menghasilkan `429` dan `Retry-After`; standar saat ini tidak menetapkan hard account lockout.

## 8. Async, outbox, realtime, dan integrations

Fondasi integrasi V1 tidak membuat transactional outbox, dispatcher, migration outbox, atau scheduled worker karena belum ada event asynchronous dari order/payment yang perlu dikirim. `GET /api/v1/health` memeriksa PostgreSQL, Centrifugo, S3, Brevo, dan WAHA secara on-demand dan paralel tanpa periodic polling. PostgreSQL diperlakukan sebagai dependency eksternal bernama `database`, sejajar dengan provider lain. Status utama `ok` menyatakan proses API hidup; setiap dependency melaporkan `up`, `down`, atau `disabled` secara independen dan kegagalan salah satunya tidak mengubah respons menjadi `503`.

Ketika email, Centrifugo, atau WAHA mulai dipicu oleh event bisnis nyata, gunakan `integration_outbox` yang ditulis dalam transaction domain. Outbox tersebut harus memiliki event type, aggregate reference, payload teredaksi, status, attempts, next-attempt time, dan last error yang aman.

Implementasi outbox di masa berikutnya tidak boleh memakai BullMQ, pg-boss, Redis, atau job queue framework tanpa keputusan arsitektur baru. Dispatcher yang dipilih harus:

- menggunakan `FOR UPDATE SKIP LOCKED`;
- memiliki retry/backoff dan dead-letter atau terminal failure state;
- idempoten terhadap duplicate delivery;
- tidak memblokir request utama;
- dapat dipindahkan ke process terpisah jika volume terbukti membutuhkannya.

`@nestjs/schedule` tetap tersedia untuk kebutuhan dispatcher masa depan, bukan untuk polling health pada V1.

Centrifugo hanya menjadi delivery channel. REST tetap sumber kebenaran. Event realtime memuat event ID/type, resource ID, dan version atau updated-at; tidak memuat PII, token, atau URL private.

S3 proof storage harus private, menggunakan presigned upload/download, membatasi MIME/ukuran, memverifikasi magic bytes, dan tidak mengekspos object key mentah ke client.

## 9. Observability

- Pertahankan `X-Request-Id` dari ingress sampai log dan error envelope.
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

Baseline backend saat ini tidak memasang test runner, testing utility, HTTP test client, script test, atau test suite. Jangan menambahkan framework pengujian sampai pemilik repository memutuskan kebutuhan dan pendekatannya.

Verifikasi minimum untuk setiap perubahan adalah lint, format check, build, serta smoke test terfokus terhadap perilaku yang diubah. Perubahan kontrak API juga wajib diperiksa melalui OpenAPI. Perubahan entity tetap memerlukan migration eksplisit yang ditinjau sebelum dijalankan.

Ketiadaan automated test adalah risiko yang diterima untuk baseline saat ini, bukan bukti bahwa behavior telah aman. Sebelum aturan bisnis berisiko tinggi seperti uang, stok, idempotensi, atau concurrency diimplementasikan, keputusan tentang automated testing harus dibuka kembali.

## 12. Quality gates dan definition of done

Sebelum feature dianggap siap:

```bash
pnpm lint
pnpm format:check
pnpm build
```

Feature yang mengubah entity wajib memiliki migration eksplisit dan migration smoke test. Feature yang mengubah API wajib memperbarui OpenAPI dan menghasilkan tipe frontend melalui workflow `pnpm api:types`; generated frontend type tidak diedit manual.

Deployment trigger belum dikunci oleh owner, tetapi seluruh quality gate di atas harus tersedia sebelum deployment production. CI harus memakai frozen lockfile.

## 13. Urutan vertical slice yang disarankan

1. Auth/session/role guard dan error contract.
2. Catalog/menu dan table QR session.
3. Create order dengan price/tax snapshot dan idempotency.
4. Cashier order processing dan payment confirmation manual.
5. Reporting eligibility berdasarkan status bisnis yang sah.
6. S3 QRIS proof, outbox email, dan Centrifugo invalidation setelah core flow stabil.
7. Inventory/BOM/FEFO/stock opname, reviews, AI, dan modul roadmap setelah scope serta acceptance criteria dikonfirmasi.

## 14. Checklist implementer

- [ ] Feature memiliki module boundary dan owner business rule.
- [ ] Request schema Zod dan OpenAPI tersedia.
- [ ] Error code, status HTTP, dan envelope terdokumentasi.
- [ ] Authorization dan PIN policy eksplisit bila diperlukan.
- [ ] Transaction boundary, idempotency, lock, retry, dan audit ditentukan.
- [ ] Nominal memakai integer dan snapshot historis.
- [ ] Migration eksplisit sudah direview.
- [ ] Log tidak mengandung secret, PII berlebihan, body sensitif, atau raw SQL.
- [ ] Loading, success, empty, failure, retry, dan concurrency case diverifikasi sesuai risiko perubahan.
- [ ] `pnpm lint`, `pnpm format:check`, dan `pnpm build` lulus.
