# Banyu Bening Resto API

Backend NestJS untuk aplikasi Banyu Bening Resto. Identity/access, staff management, konfigurasi, koneksi PostgreSQL, health check, dan dokumentasi OpenAPI sudah tersedia. Modul transaksi restoran belum dibangun.

Roadmap capability dan aturan release backend tersedia di [Backend Release Roadmap](docs/backend-release-roadmap.md). Satu versi adalah satu milestone dan dapat terdiri dari banyak commit.

## Menjalankan lokal

Gunakan Node.js 24 dan pnpm. Salin `.env.example` menjadi `.env.local`, lalu isi `DATABASE_URL` dengan kredensial PostgreSQL **development**. Jangan commit file ini. `CORS_ORIGINS` berisi satu atau beberapa origin frontend yang dipisahkan koma.

```bash
pnpm install
pnpm start:dev
```

Backend berjalan di `http://localhost:4050`. Startup gagal jika variabel lingkungan tidak valid atau PostgreSQL tidak dapat dihubungi. Frontend lokal berjalan di `http://localhost:5173`.

| URL              | Kegunaan                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/health` | Memeriksa PostgreSQL, Centrifugo, S3, Brevo, dan WAHA secara paralel; setiap dependency melaporkan statusnya sendiri. |
| `/api/v1/auth/*` | CSRF bootstrap, login, refresh rotation, logout, dan current user berbasis cookie.                                    |
| `/api/v1/staff`  | Staff listing dan management sesuai hierarchy Owner → Admin → Cashier.                                                |
| `/openapi.json`  | Kontrak OpenAPI yang dihasilkan dari anotasi NestJS.                                                                  |
| `/docs`          | Dokumentasi interaktif Scalar dengan identitas Banyu Bening.                                                          |
| `/`              | Mengarahkan browser ke `/docs`.                                                                                       |

URL tersebut tersedia juga di produksi. Atur `DATABASE_URL`, `CORS_ORIGINS`, dan secret auth pada environment server sebelum mendorong perubahan ke branch yang memicu deploy. Workflow deploy yang ada tidak mengatur variabel aplikasi ini.

Semua respons controller API dibungkus interceptor global. Respons sukses health memuat `status` aplikasi dan map `integrations`. Error HTTP memakai bentuk yang sama dengan `success:false`, `data:{}`, `meta:null`, dan rincian error pada `error`; kode status HTTP tetap dipertahankan. Error tak terduga dikirim tanpa detail internal. Endpoint paginasi kelak dapat mengembalikan `PaginatedResult(items, { page, limit, total })` agar interceptor mengisi `meta`.

Validasi request berbasis Zod sudah didaftarkan secara global. Saat menambah endpoint dengan input, definisikan schema Zod pada DTO fitur dan pasang melalui `@Body({ schema })`, `@Query({ schema })`, atau `@Param({ schema })`; input tanpa schema tidak divalidasi otomatis.

## Log dan observabilitas

Backend menulis structured JSON log ke stdout melalui Pino. Setiap request HTTP mendapat `X-Request-Id` baru dan satu log akhir berisi metode, pola route, status, durasi, serta apakah koneksi terputus. Query TypeORM menghasilkan log berisi operasi SQL, sidik query (`queryFingerprint`), dan `requestId` yang sama; query gagal dan query di atas 500 ms mendapat log tambahan. Pekerjaan di luar request memakai `requestId: "background"`.

Body, header autentikasi, query string URL, parameter SQL, dan teks SQL mentah tidak dicatat. Ini mengurangi risiko bocornya kredensial atau data pelanggan, tetapi `queryFingerprint` tetap memungkinkan pencarian query berulang. Pengumpulan, retensi, dan alert log diatur pada platform deploy. Operasi yang kelak tidak melewati TypeORM, misalnya panggilan ke API eksternal, perlu mencatat log melalui `Logger` NestJS di service terkait.

## Migrasi database

TypeORM memakai migrasi eksplisit. `synchronize` dan `migrationsRun` dimatikan; startup dan health check tidak mengubah schema. Migration `CreateAuthTables` membuat users, auth sessions, dan audit logs.

Entity dan migrasi **ditulis sebagai `.ts` di `src/`**. Setelah `pnpm build`, TypeScript menghasilkan `.js` di `dist/`, sehingga pola `*.entity.js` dan `migrations/*.js` pada data source menunjuk file yang dijalankan Node.js. Perintah migrasi di bawah membangun source terlebih dahulu. Menunjuk `*.ts` tanpa runner TypeScript akan membuat proses production gagal memuat entity/migrasi.

Untuk database development, tinjau migration auth lalu jalankan:

```bash
pnpm db:migrate:local
```

Setelah migration berhasil, jalankan [`docs/auth-bootstrap.sql`](docs/auth-bootstrap.sql) secara manual untuk membuat tiga akun awal. Credential di dalam file diketahui dan tidak boleh diperlakukan sebagai secret production.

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
