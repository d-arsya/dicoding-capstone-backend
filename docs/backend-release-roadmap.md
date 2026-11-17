# Backend Release Roadmap

Status: `v0.8.0` Stock Opname telah dirilis; development berikutnya adalah reporting Owner read-only sebagai vertical slice menuju `v0.9.0`.

Target operasional pertama: `v1.0.0`

## Aturan versioning

Backend mengikuti Semantic Versioning. Satu versi adalah satu milestone produk dan dapat terdiri dari banyak commit, pull request, migrasi, dokumentasi, serta perbaikan.

- `0.x.0` menambahkan capability utama sebelum backend siap digunakan sebagai SaaS operasional restoran.
- `0.x.y` memperbaiki bug, security issue, atau kontrak kecil pada milestone yang sudah dirilis.
- Nomor versi diubah sekali pada release commit setelah acceptance gate milestone lulus.
- Setiap release memiliki Git tag immutable `vX.Y.Z`, release notes, serta image Docker dengan tag versi dan commit SHA. Tag `latest` tetap diterbitkan dari `main` sebagai alias deployment.
- Versi package dan Git tag harus konsisten. Mulai `v0.1.0`, versi produk juga diekspos melalui health response; commit SHA dicatat terpisah agar deployment dari beberapa commit dalam satu milestone dapat dibedakan.
- Prefix `/api/v1` adalah versi kontrak HTTP, bukan versi produk. Setelah `v1.0.0`, breaking API change harus mempertahankan kompatibilitas atau memakai prefix baru.

## Roadmap menuju `v1.0.0`

| Versi        | Outcome                      | Capability dan acceptance gate                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0.0.1`      | Backend foundation           | NestJS, PostgreSQL, explicit migration infrastructure, environment validation, OpenAPI, API envelope, Pino logging, request ID, Docker, CI/CD, health monitoring, serta adapter S3, Centrifugo, WAHA, dan Brevo tersedia. Belum ada modul bisnis.                                                                                                                                                                                                        |
| `0.1.0`      | Identity and access          | User dan staff session tersedia untuk Owner, Admin, dan Cashier. Login, refresh rotation, reuse detection, logout, current user, single active session, role guard, CSRF, throttling, bcrypt password/PIN, dan immediate revocation berfungsi. Milestone historis ini masih memakai bootstrap single-tenant; provisioning Platform Admin menggantikannya pada `0.6.0`.                                                                                   |
| `0.2.0`      | Restaurant master data       | Milestone historis single-tenant: Owner/Admin dapat mengelola konfigurasi restoran dan riwayat tarif efektif; Admin mengelola kategori, menu, availability, opsi, gambar WebP private melalui presigned S3, dan meja. QR token dapat dirotasi; public table resolution serta public catalog tersedia, tetapi belum memiliki `tenant_id` dan akan dimigrasikan pada `0.6.0`.                                                                              |
| `0.3.0`      | Customer ordering            | Customer dapat membuat order anonim idempoten dari QR meja dengan telepon E.164, nama opsional, snapshot menu/opsi/harga/pajak, invoice `YYYYMMDD-####`, expiry lazy + scheduler, serta cash `pending_payment` atau QRIS `pending_proof`. QRIS static diverifikasi melalui S3/Sharp/ZXing; public tracking dan cashier queue/detail read-only tersedia. Konfirmasi `Paid`, payment proof, inventory, fulfillment, realtime, dan outbox belum diaktifkan. |
| `0.4.0`      | Inventory and BOM            | Ingredient memakai immutable base unit dan integer quantity. Draft/receive pembelian, stock batch, expiry, stock ledger, resep/BOM mutable dengan optimistic revision, signed option adjustment, FEFO availability, order requirement snapshot, dan audit stok tersedia. Stok belum dipotong sampai order berstatus `Paid`; opening balance, stock opname, dan HPP aktual tetap berada pada milestone berikutnya.                                        |
| `0.5.0`      | Payment and core POS         | Cash confirmation dan QRIS manual dengan private proof upload tersedia. Verification, rejection, resubmission, idempotency, row lock, perubahan ke `Paid`, FEFO consumption, HPP snapshot, pajak, audit, dan transactional outbox berjalan atomik. Cashier menangani `Paid → Processing → Ready → Delivered`; Centrifugo mengirim invalidation event.                                                                                                    |
| `0.6.0`      | SaaS tenancy foundation      | **Dirilis.** `tenants` dengan satu hostname aktif dan Platform Admin environment tersedia; row legacy di-backfill ke Banyu Bening dan seluruh resource/worker menjadi tenant-aware. Tenant dan Owner diprovisikan transactionally, auth/staff terikat tenant, dan same-origin `/api` ingress ditandatangani. DNS/certificate/hosting serta activation gate production tetap manual.                                                                      |
| `0.7.0`      | Cashier operations           | Cashier dalam tenant aktif dapat membuka/menutup shift, mencatat opening dan counted cash, melihat cash/QRIS total serta variance, melakukan void sebelum `Paid` dengan alasan dan Owner PIN, melihat order aktif per meja, membuat order tambahan sebagai invoice baru, serta mencetak struk browser 58 mm. Refund setelah `Paid` belum termasuk.                                                                                                       |
| `0.8.0`      | Stock opname                 | Stock opname tenant-scoped mencatat system/actual quantity, variance, reason, dan adjustment ledger. Loss memakai expired-first lalu FEFO; gain membuat synthetic adjustment batch. Owner memperoleh akses baca saja dan Admin menjalankan mutation dengan optimistic revision serta posting idempoten.                                                                                                                                                  |
| `0.9.0`      | Owner reporting              | Owner memperoleh shift report, omzet transaksi Paid sebelum pajak, rekap pajak internal, payment breakdown, pembelian, kelengkapan HPP, estimasi gross profit, adjustment Stock Opname, stok kritis, dan expiry list tanpa dapat melihat tenant lain. Sistem tidak mengklaim laba bersih atau laporan pajak resmi.                                                                                                                                       |
| `0.10.0`     | Customer feedback            | Satu review dapat dibuat untuk setiap order Paid dalam tenant yang sama. Rating, komentar, review history, dan manual label oleh Admin tersedia. Struktur data siap menerima sentiment tanpa mewajibkan layanan AI.                                                                                                                                                                                                                                      |
| `0.11.0`     | Release candidate foundation | Migration rehearsal dilakukan pada database kosong dan database legacy single-tenant, termasuk backfill tenant, orphan check, cross-tenant negative test, seed/demo berlabel, API smoke flow lengkap, observability/redaction review, backup/restore procedure, OpenAPI final, deployment rollback, serta UAT awal. Tidak menambah capability domain baru.                                                                                               |
| `1.0.0-rc.N` | UAT candidate                | Setiap candidate hanya memuat perbaikan hasil UAT. Perubahan kontrak atau migrasi menghasilkan RC berikutnya dan dicatat di changelog.                                                                                                                                                                                                                                                                                                                   |
| `1.0.0`      | Backend SaaS siap digunakan  | Alur QR meja → katalog → order → cash/QRIS → POS → inventory → shift → laporan → review berjalan per tenant pada deployment produksi, dan isolation gate membuktikan tenant tidak dapat membaca data, event, atau asset tenant lain. Release mempromosikan RC yang lulus tanpa menambah fitur baru.                                                                                                                                                      |

## Roadmap FSD setelah `v1.0.0`

| Versi   | Outcome dan acceptance gate                                                                                                                                                                                                                                                                                            |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1.1.0` | FastAPI recommendation dan menu pendamping tersedia melalui kontrak backend yang terversi serta tenant-scoped. Timeout, fallback, dan circuit-break behavior terbukti menjaga katalog serta ordering tetap berjalan saat layanan AI gagal.                                                                             |
| `1.2.0` | Demand forecast dan restock recommendation tersedia per tenant dengan rentang data, waktu pembaruan, serta status estimasi yang jelas. Output dapat ditelusuri ke snapshot input dan tidak mengubah stok tanpa persetujuan pengguna.                                                                                   |
| `1.3.0` | RAG chatbot, intent classification, knowledge-base tenant-scoped, anonymous chat log, fallback, dan kanal WAHA tersedia. Sumber jawaban dapat diaudit, data sensitif diredaksi, dan retrieval tidak pernah mengambil dokumen tenant lain.                                                                              |
| `1.4.0` | Review sentiment, manual relabel dataset, complaint detection, in-app notification, Brevo email, dan dashboard kepuasan tersedia per tenant. Label manual tetap menjadi koreksi final, notification delivery dapat di-retry secara idempoten, dan data pelanggan tidak bocor ke tenant lain, log, atau event realtime. |

Payment gateway, EDC, KDS/Kitchen role, split bill, member, voucher, GoFood, open bill, dan advanced refund tidak memiliki target versi sampai requirement-nya disetujui.

Kontrak lengkap migration, hostname, Platform Admin, dan activation gate tenant kedua tersedia di [SaaS Tenancy Contract](backend-saas-tenancy.md). Pada `v0.6.0`, tenant/domain diprovisikan melalui Platform Admin/prosedur operator yang auditable. DNS, certificate, serta pemasangan domain frontend disiapkan manual; self-service signup, shared user membership, billing, dan impersonation belum termasuk.

## Release contract

- Commit dalam satu milestone dapat memakai `feat`, `fix`, `refactor`, `docs`, dan migration commit tanpa menaikkan versi package.
- Release commit memperbarui versi package, `CHANGELOG.md`, migration notes, compatibility notes, dan rollback notes. Versi kontrak OpenAPI hanya berubah jika kontrak HTTP memang memasuki versi baru.
- Setiap perubahan entity memiliki forward migration eksplisit. Sejak `v0.3.0`, destructive migration wajib memiliki backfill dan rollback procedure.
- Setiap perubahan kontrak OpenAPI disebutkan dalam release notes agar frontend dapat mengadopsinya menggunakan versioning sendiri.
- Business event eksternal mulai memakai transactional outbox ketika payment, realtime, atau notification memiliki producer domain nyata.
- Release tag menerbitkan image Docker `vX.Y.Z` dan `sha-<full-commit-sha>`. Branch `main` tetap menerbitkan `latest` untuk deployment yang berjalan.

## Quality dan acceptance gate

Setiap release wajib melewati:

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check
pnpm build
git diff --check
```

Selain pemeriksaan tersebut:

- migration ditinjau dan dijalankan pada database development;
- migration tenancy direhearsal pada database kosong dan database legacy berisi data, termasuk null/orphan/cross-tenant constraint check;
- endpoint yang berubah menjalani smoke verification melalui OpenAPI;
- seluruh endpoint, public token, realtime channel, outbox, dan presigned object tenant-owned memiliki negative isolation test;
- host-context, same-origin rewrite, cookie/CSRF, S3 CORS, dan realtime origin diuji pada apex, admin host, dua tenant subdomain, serta minimal satu custom domain;
- secret, credential, PIN, payment proof, request body sensitif, dan raw SQL tidak muncul di log;
- release notes mencantumkan known limitation dan perubahan yang memengaruhi consumer;
- deployment memiliki langkah rollback yang sesuai dengan perubahan schema;
- milestone yang menyentuh alur pengguna menjalani UAT terhadap acceptance criteria versinya.

Automated test runner tersedia sejak `v0.1.0`. Setiap milestone berikutnya wajib menambah test terfokus untuk aturan bisnis, migration, authorization, dan kontrak publik yang berubah.

## Asumsi produk

- `v1.0.0` berarti backend SaaS operasional multi-tenant, dengan satu bisnis/restoran per tenant pada baseline, termasuk cash, QRIS manual, inventory, shift, reporting dasar, dan review yang terisolasi.
- Platform Admin global, tiga surface, custom domain tenant, dan satu canonical API termasuk foundation `v1.0.0`. Multi-outlet, billing/subscription, tenant switching lintas membership, lifecycle delete tenant, impersonation, serta self-service signup tetap memerlukan requirement dan milestone tersendiri.
- Seluruh modul AI dirilis setelah `v1.0.0`; kegagalan AI tidak boleh mengganggu alur transaksi.
- Pajak disimpan sebagai konfigurasi generik dan snapshot invoice; sistem tidak mengklaim klasifikasi pajak resmi.
- QRIS diverifikasi manual oleh Cashier. Setiap upload ulang menjadi attempt baru dan seluruh bukti tetap private serta auditable.
- Refund setelah `Paid` ditunda. `v1.0.0` hanya mendukung void sebelum settlement.
- Frontend mempunyai versioning sendiri dan tidak harus menggunakan nomor versi yang sama dengan backend.
