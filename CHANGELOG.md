# Changelog

Semua perubahan penting backend dicatat di dokumen ini. Satu versi adalah satu milestone dan dapat mencakup banyak commit.

## [Unreleased]

### Fixed

- Seeder development kini membuat token QR meja 43 karakter (format sama dengan token asli); token UUID 36 karakter sebelumnya ditolak endpoint order publik sehingga meja demo tidak bisa dipakai memesan.
- README menyebut email akun demo yang benar (`banyubening.<role>@tumbass.my.id`).

### Changed

- Pesan error dan validasi untuk client kini berbahasa Indonesia, termasuk pesan bawaan Zod; error code tidak berubah dan tetap menjadi kontrak mesin.
- Service besar (inventory, catalog, orders, payment) dipecah per sub-feature tanpa perubahan perilaku; `/openapi.json` identik byte demi byte.
- Standar kode diperketat: TypeScript `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, larangan `any`, dan CI menjalankan lint, format, serta typecheck sebelum test.

### Removed

- Deklarasi `@ApiBody` manual dan `order-request.dto.ts`; dokumentasi request body sudah dibangkitkan dari schema Zod oleh Nest 12.

## [0.9.0] - 2026-11-18

### Added

- Reporting Owner tenant-scoped untuk transaksi Paid, HPP tercakup, top menu, shift ditutup, pembelian diterima, adjustment Stock Opname, stok kritis, dan batch kedaluwarsa.
- Riwayat shift ditutup dengan pagination dan indeks reporting aditif untuk jalur tanggal utama.

### Compatibility

- Migration `AddReportingIndexes20261118100000` hanya menambah indeks parsial; jalankan pada production agar query laporan tetap cepat. Endpoint `/api/v1/reports/*` hanya dapat diakses Owner dan tetap memakai envelope API standar.

### Known limitations

- Acceptance browser Owner untuk dashboard reporting masih harus diselesaikan pada environment deployment.

## [0.8.0] - 2026-11-17

### Added

- Stock Opname tenant-scoped untuk penghitungan penuh atau bahan terpilih, snapshot per baris, optimistic revision, posting idempoten, dan riwayat read-only Owner.
- Penyesuaian kehilangan mengalokasikan batch kedaluwarsa lebih dahulu lalu FEFO; penambahan stok membuat batch adjustment dengan nilai rupiah dan tanggal kedaluwarsa tervalidasi.

### Changed

- Stock batch dapat berasal dari purchase atau baris Stock Opname dengan constraint sumber eksklusif; shortage operasional diselesaikan saat bahan dihitung tanpa mengubah HPP historis order.

### Known limitations

- Migration `CreateStockOpname20261117100000` harus dijalankan sebelum runtime Stock Opname dan tidak boleh di-down setelah adjustment diposting.
- Generated OpenAPI frontend dan acceptance browser Admin/Owner masih harus diselesaikan pada environment deployment.

## [0.7.0] - 2026-11-16

### Added

- Seeder development deterministik berbasis factory untuk data demo katalog, inventory/BOM, order, pembayaran, dan histori tenant Banyu Bening.
- Guard seeder membatasi reset hanya pada `NODE_ENV=development` dan database loopback; konfigurasi restoran serta user existing tetap dipertahankan.
- Shared Cashier shift tenant dengan opening/counting cash, settlement attachment, persisted closing totals, dan signed variance.
- Cashier additional invoice, void pesanan belum dibayar dengan PIN Owner, manual QRIS khusus order Cashier, serta receipt data tanpa nomor telepon atau bukti pembayaran.

### Changed

- Settlement Tunai, penerimaan bukti QRIS publik, dan manual QRIS kini memerlukan shift aktif dan tetap memakai transaksi stok/HPP yang sama.
- Order dan payment state mendukung source/void metadata dengan composite tenant foreign key serta proof attempt `cancelled`.

### Fixed

- Idempotency shift tidak lagi mencoba memakai foreign key `resource_id` khusus order; migration lanjutan membuat kolom tersebut nullable untuk scope non-order.

### Known limitations

- Migration `CreateCashierOperations20261116130000` harus direhearsal dan dijalankan manual sebelum runtime v0.7; migration down tidak boleh dijalankan setelah data v0.7 terbentuk.

## [0.6.2] - 2026-11-16

### Fixed

- Transformer safe integer kini menerima nilai nullable sehingga order dengan snapshot biaya opsional dapat disimpan tanpa error 500.
- Cashier order queue kini mengembalikan envelope paginated standar dengan array pada `data` dan pagination pada `meta`, sesuai kontrak OpenAPI.
- Log query database normal tidak lagi memenuhi output; slow query dan query gagal tetap mencatat operasi, relation, jumlah parameter, serta metadata aman tanpa SQL atau nilai parameter.
- Log HTTP mencatat route template, bentuk body tanpa nilai, nama parameter/query, ukuran request/response, dan response error code.
- Unhandled exception kini menyertakan request/response summary, error, dan stack terstruktur agar respons 500 dapat ditelusuri melalui request ID.

### Compatibility

- Tidak ada endpoint, entity, atau migration baru dari `v0.6.1`; patch ini menjadi baseline minimum frontend `v0.4.0`.

## [0.6.1] - 2026-11-15

### Fixed

- Response OpenAPI payment settlement, proof rejection/access, fulfillment transition, proof attempt, dan inventory shortage kini memakai DTO eksplisit, bukan schema object generik.
- Metadata field nullable pada kontrak katalog, restoran, order, inventory, health, dan Platform Admin kini menghasilkan tipe frontend yang tepat.
- Verifikasi object gambar melakukan retry terbatas ketika object yang baru diunggah belum langsung terlihat oleh S3-compatible storage.

### Compatibility

- Tidak ada perubahan endpoint, request body, aturan bisnis, entity, atau migration dari `v0.6.0`; verifikasi object gambar kini lebih tahan terhadap jeda visibilitas storage.
- Patch ini menjadi baseline minimum untuk frontend `v0.3.0` agar generated API types dapat dipakai tanpa type override manual.

## [0.6.0] - 2026-11-13

### Added

- Fondasi SaaS multi-tenant dengan tabel `tenants` sebagai gabungan identitas tenant dan konfigurasi restoran.
- `tenant_id` non-null, business uniqueness tenant-scoped, serta composite foreign key pada relasi tenant-owned yang berisiko.
- Host resolver untuk public, Platform Admin, dan tenant surface melalui ingress HMAC serta `GET /public/host-context`.
- Platform Admin tunggal dari environment dengan session host-only terpisah, audit persisten, dan tenant lifecycle management.
- Provisioning tenant pending dan Owner awal secara transactional tanpa bootstrap credential database.
- Tenant authentication, forced password change, dan staff management Owner → Admin → Cashier.
- Migration rehearsal untuk database kosong dan data legacy Banyu Bening.

### Changed

- Konfigurasi restoran singleton dipindahkan ke row tenant; satu tenant mewakili satu bisnis/restoran.
- Query, session, idempotency, audit, outbox, realtime channel, storage path, scheduler, invoice counter, serta transaksi uang/stok membawa tenant context.
- Email user tetap unik global agar login `{ email, password }` tidak ambigu. Table token dan order tracking token tetap global-unique sebagai resolver tenant publik.
- Disable tenant atau staf mencabut session aktif; reset password Owner/staf memaksa pergantian password tanpa mencatat credential pada audit.
- Update email staf dinormalisasi lowercase, diaudit, serta mencabut session target.

### Known limitations

- Production migration, backup/restore rehearsal, dan activation gate tenant kedua tetap harus dijalankan manual sebelum onboarding tenant berikutnya.
- DNS, certificate, pemasangan hostname Vercel, S3 CORS, dan Centrifugo origin dikelola manual di luar aplikasi.
- Multi-outlet, billing/subscription, tenant switching lintas membership, impersonation, self-service signup, dan hard delete tenant tidak termasuk.
- Platform Admin tidak memperoleh akses otomatis ke order, payment proof, PII, atau inventory tenant.

## [0.5.0] - 2026-11-11

### Added

- Settlement Tunai dan QRIS manual dengan private proof upload, verifikasi/rejection/resubmission, dan audit history.
- Atomic `Paid` transition dengan FEFO stock consumption, HPP aktual, inventory shortage tracking, dan snapshot tax/order.
- Fulfillment Cashier `Paid → Processing → Ready → Delivered`.
- Transactional outbox, retry/dead-letter delivery, Centrifugo JWT credentials, dan realtime invalidation untuk Cashier serta pelanggan.

### Known limitations

- Proof tidak dihapus otomatis; shift, void, refund, receipt, KDS, split bill, dan payment gateway belum termasuk.

## [0.4.0] - 2026-11-11

### Added

- Master ingredient dengan immutable base unit integer, expiry policy, threshold, dan stock summary.
- Draft/receive/cancel purchase dengan stock batch, immutable ledger, FEFO ordering, backdated receive, dan idempotency receive.
- Mutable menu BOM dengan optimistic revision, signed option adjustment, serta snapshot kebutuhan bahan pada order baru.
- Effective menu availability berdasarkan override manual dan valid stock tanpa mengekspos detail inventory ke public catalog.

### Known limitations

- Belum ada stock consumption, HPP aktual, payment confirmation, opening balance, stock opname, atau stock adjustment.
- Purchase received immutable sampai milestone stock opname.
- Tidak ada reservasi sehingga pemeriksaan stok saat create order tidak menjamin ketersediaan saat pembayaran.

## [0.3.0] - 2026-11-11

### Added

- Customer ordering anonim dari QR meja dengan nama opsional dan telepon E.164 wajib.
- Snapshot menu, opsi, subtotal, tarif pajak, pajak, total, invoice harian, expiry, dan status history.
- Idempotency key per meja dengan replay response dan konflik fingerprint.
- Cash `pending_payment` dan QRIS `pending_proof`; QRIS statis dapat dikonfigurasi melalui upload S3, validasi magic bytes/dimensi, decode payload, dan CRC.
- Public order tracking serta cashier queue/detail read-only dengan lazy expiry dan scheduler multi-instance-safe.
- Batas request order, throttling per IP, batas tiga order pending per meja, dan redaction telepon/token pada log serta queue.

### Known limitations

- Belum ada payment proof, konfirmasi `Paid`, inventory/HPP, fulfillment, void, manual Cashier order, realtime event, atau outbox.
- QRIS tetap static; QR dinamis ditolak. Pengguna bertanggung jawab memastikan QRIS yang dikonfigurasi sesuai merchant.
- Nama dan telepon pelanggan disimpan untuk operasi restoran tanpa anonimisasi otomatis; kebijakan retensi PII belum diimplementasikan.

## [0.2.2a] - 2026-11-10

### Fixed

- Seluruh endpoint auth, staff, restaurant, catalog, table, dan public API kini mendokumentasikan response envelope `{ success, data, meta, error }` di OpenAPI.
- Response paginasi mendokumentasikan `data` sebagai array dan `meta` sebagai `ApiMetaDto`.
- OpenAPI response status diselaraskan dengan status HTTP aktual, termasuk `201` untuk create dan `200` untuk mutation yang memakai `@HttpCode(200)`.
- Generated frontend OpenAPI types diperbarui dari kontrak terbaru.

## [0.2.2] - 2026-11-10

### Fixed

- Menjaga penggantian dan penghapusan gambar menu tetap aman terhadap konkurensi row-lock; object lama dibersihkan berdasarkan snapshot yang benar setelah commit.
- Verifikasi object S3 kini menolak content type yang kosong selain MIME WebP.

## [0.2.1] - 2026-11-10

### Fixed

- Menyelaraskan endpoint mutation option group dan choice dengan kontrak `/menu-option-groups/*` serta `/menu-option-choices/*`.

## [0.2.0] - 2026-11-10

### Added

- Konfigurasi restoran singleton dan tarif pajak efektif berbasis basis points dengan history immutable serta pembatalan tarif masa depan.
- Master kategori, menu, availability, option group/choice, meja, QR token, table resolution, dan public catalog.
- Foundation presigned image upload/download dengan verifikasi WebP maksimal 2 MB melalui `S3_PUBLIC`.
- Credentialed CORS, metadata versi/commit pada health, dan audit trail untuk mutation master data.

### Known limitations

- Order, table session, payment, inventory, realtime event, dan frontend image preprocessing belum termasuk milestone ini.
- Tarif awal 1100 bps adalah konfigurasi generik dan bukan klasifikasi pajak resmi.
- QR token tetap berlaku sampai meja dinonaktifkan atau token dirotasi.

## [0.1.0] - 2026-11-10

### Added

- Identity and access foundation untuk Owner, Admin, dan Cashier.
- Login, refresh-token rotation dengan reuse detection, logout, current-user, dan single active session.
- CSRF protection, throttling, role guard, staff management, dan immediate session revocation.
- Entity serta migration eksplisit untuk users, auth sessions, dan audit logs.
- SQL bootstrap manual idempoten untuk tiga akun awal; test memakai seeder terisolasi.
- Test suite untuk auth, session, role hierarchy, cookie/CSRF behavior, migration, dan HTTP smoke flow.

### Security

- Password dan PIN disimpan sebagai bcrypt hash dengan cost 12.
- Token hanya dikirim melalui HttpOnly cookie bernama `access_token`, `refresh_token`, dan `csrf_token`.
- Credential, token, PIN, dan secret tidak dikirim ke client atau dicatat ke log.

### Known limitations

- Credential bootstrap (`password` / `1234`) sengaja diketahui dan harus diganti secara operasional sebelum penggunaan production.
- Modul katalog, meja, order, payment, inventory, reporting, dan review belum termasuk milestone ini.

## [0.0.1] - 2026-11-10

### Added

- Fondasi aplikasi NestJS dengan TypeScript ESM, PostgreSQL, dan TypeORM.
- Konfigurasi environment tervalidasi menggunakan Zod.
- API prefix `/api/v1`, response envelope, exception filter, dan OpenAPI/Scalar documentation.
- Structured JSON logging melalui Pino, request correlation menggunakan `X-Request-Id`, serta redaction data sensitif.
- Docker image dan GitHub Actions untuk build, push, dan deployment.
- Health endpoint on-demand untuk PostgreSQL, Centrifugo, S3, Brevo, dan WAHA.
- Private S3 client dan foundation untuk presigned upload/download.
- Centrifugo HTTP client untuk health dan publish foundation.
- Brevo transactional email REST client dengan `DUMP_EMAIL` recipient override.
- WAHA session status client.
- Backend code and architecture standard serta [release roadmap](docs/backend-release-roadmap.md).

### Changed

- Email integration memakai Brevo REST API dan official SDK, menggantikan SMTP/Nodemailer.
- Pnpm Docker build dipin ke versi yang sama dengan development environment dan membaca workspace supply-chain policy.
- Docker image diterbitkan dengan tag release dan commit SHA; `latest` tetap menjadi alias deployment dari branch `main`.

### Known limitations

- Belum ada entity atau modul bisnis untuk authentication, katalog, meja, order, payment, inventory, reporting, maupun review.
- Integration adapters baru menyediakan foundation dan health diagnostics; belum dipicu oleh business event.

[0.6.2]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.6.2
[0.6.1]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.6.1
[0.6.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.6.0
[0.5.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.5.0
[0.4.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.4.0
[0.3.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.3.0
[0.2.2a]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.2.2a
[0.2.2]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.2.2
[0.2.1]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.2.1
[0.2.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.2.0
[0.1.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.1.0
[0.0.1]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.0.1
