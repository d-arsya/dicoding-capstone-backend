# Changelog

Semua perubahan penting backend dicatat di dokumen ini. Satu versi adalah satu milestone dan dapat mencakup banyak commit.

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
- Automated test runner dan test suite belum tersedia.

[0.0.1]: https://github.com/d-arsya/dicoding-capstone-backend/releases/tag/v0.0.1
