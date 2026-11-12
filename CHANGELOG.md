# Changelog

Semua perubahan penting backend dicatat di dokumen ini. Satu versi adalah satu milestone dan dapat mencakup banyak commit.

## [Unreleased]

### Changed

- Arah produk ditetapkan sebagai SaaS multi-tenant. Implementasinya mewajibkan tabel `tenants` dan `tenant_id` pada seluruh data tenant-owned.
- Banyu Bening ditetapkan sebagai tenant awal untuk backfill data legacy; satu tenant mewakili satu bisnis/restoran pada baseline.
- Tenant staff harus berasal dari session tervalidasi dan tenant guest dari token meja/order; `tenant_id` bebas dari client bukan authorization boundary.
- Satu frontend build melayani public apex, hostname Platform Admin, serta subdomain/custom domain tenant. Satu backend codebase tetap memakai canonical API domain dan menerima browser request melalui same-origin rewrite.
- DNS, certificate, pemasangan domain pada hosting, serta provisioning hostname ditetapkan sebagai tanggung jawab operator di luar aplikasi dan dilakukan manual; aplikasi menyimpan `tenant_domains` serta status verifikasinya.
- Roadmap menempatkan migration dan isolation gate SaaS sebelum capability operasional berikutnya.
- Kontrak kompatibilitas mempertahankan email login serta table/order resolver token sebagai global-unique; business uniqueness lain berpindah menjadi tenant-scoped.

### Known limitations

- Perubahan ini baru memperbarui dokumentasi. Code dan migration sampai `v0.5.0` masih single-tenant, termasuk `restaurant_config` singleton dan resource tanpa `tenant_id`.
- Deployment belum aman untuk onboarding tenant kedua sampai backfill, tenant-aware constraint, scoped query, auth/session binding, storage/realtime isolation, dan negative isolation test selesai.
- Multi-outlet, billing/subscription, tenant switching lintas membership, impersonation, dan self-service signup belum diputuskan. Platform Admin yang aktif belum berarti akses otomatis ke data operasional tenant.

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

[0.1.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.1.0
[0.4.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.4.0
[0.3.0]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.3.0
[0.0.1]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.0.1
