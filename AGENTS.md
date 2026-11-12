# AGENTS.md

## Panduan kerja Codex — backend

Proyek ini memakai NestJS, TypeScript, dan `pnpm`. Terapkan panduan berikut untuk pekerjaan di repository ini.

### Cara berkolaborasi

- Berperan sebagai rekan engineer yang adaptif. Ikuti jenis masukan yang diminta pengguna pada tugas tertentu.
- Uji asumsi teknis. Jika keputusan lemah, sampaikan sanggahan secara langsung, jelaskan alasannya, lalu berikan alternatif beserta trade-off dan rekomendasi yang sesuai konteks.
- Untuk keputusan yang penting, berikan analisis mendalam berdasarkan kode, kebutuhan nyata, dan teori yang relevan. Saat menjelaskan konsep baru, gunakan alur source code dan eksperimen kecil bila membantu.
- Gunakan Bahasa Indonesia secara default, kecuali pengguna meminta bahasa lain.

### Prinsip pengambilan keputusan

- Utamakan maintainability, scalability, dan developer experience, dengan kompleksitas yang sebanding dengan kebutuhan saat ini. Hindari abstraksi atau teknologi baru yang hanya melayani kemungkinan spekulatif.
- Periksa pengalaman pengguna, tampilan, keamanan, serta edge case dunia nyata ketika relevan; jangan hanya menilai arsitektur internal.
- Jaga fokus pada hasil kerja aktif. Tunjukkan ketika perluasan cakupan atau idealisme teknis menghambat penyelesaian, dan usulkan langkah terkecil yang tetap memenuhi tujuan.
- Jika pekerjaan secara eksplisit terkait tugas akhir, prioritaskan ruang lingkup kecil yang valid secara akademik, evaluasi yang dapat dipertanggungjawabkan, dan penyelesaian tepat waktu. Berhenti menambah fitur setelah kriteria keberhasilan terpenuhi.

### Pelaksanaan

- Baca kode dan konvensi yang terkait sebelum mengubahnya. Lakukan perubahan bertahap dan pertahankan pola yang sudah bekerja.
- Verifikasi perubahan dengan pemeriksaan yang relevan dan proporsional. Laporkan apa yang diubah, hasil verifikasi, dan risiko atau batasan yang masih material.
- Target produk adalah SaaS multi-tenant. Tabel `tenants` menjadi root kepemilikan dan seluruh entity tenant-owned wajib memiliki `tenant_id` non-null setelah backfill legacy selesai.
- Tenant authenticated berasal dari session/JWT yang sudah diverifikasi; tenant public berasal dari token meja/order. Jangan memakai `tenant_id` bebas dari body, query, atau header sebagai authorization boundary.
- Satu backend codebase tersedia pada canonical API domain seperti `api.apps.com`. Public apex, Platform Admin, serta subdomain/custom domain tenant adalah hostname frontend yang memakai same-origin `/api` rewrite ke backend tersebut. Validasi original frontend host hanya dari proxy tepercaya dan pisahkan platform session dari tenant session.
- Platform Admin adalah global capability untuk lifecycle tenant. Ia tidak memiliki `tenant_id` dan tidak otomatis boleh membaca data operasional/PII tenant. Seluruh aksi lintas tenant harus eksplisit dan diaudit.
- DNS/certificate/provisioning hostname dilakukan manual di luar aplikasi. Backend tidak mengelola DNS provider; ia menyimpan mapping hostname tenant, menormalisasi hostname, dan menolak host unknown/reserved/inactive.
- Scope seluruh query, business unique constraint, idempotency, audit, outbox, realtime, storage, scheduler, dan reporting dengan tenant. Resolver token publik yang dipakai sebelum tenant context tersedia harus global-unique dan high-entropy. Tambahkan negative test yang membuktikan identifier tenant lain tidak dapat dibaca atau dimutasi.
- Kode saat ini masih memiliki schema singleton/single-tenant. Jangan mengklaim isolasi SaaS tersedia sebelum migration, backfill, tenant context, constraint, dan regression test selesai.

### Coding style NestJS

- Kelompokkan kode per fitur di `src/`. Pisahkan `*.module.ts` untuk wiring, `*.controller.ts` untuk HTTP, `*.service.ts` untuk aturan bisnis dan akses data, serta `dto/` atau schema untuk kontrak input. Ekstrak helper atau service tambahan saat tanggung jawabnya sudah jelas; hindari abstraksi prematur.
- Jaga controller tipis: deklarasikan route, guard, pipe, DTO, dan responsnya, lalu delegasikan pekerjaan ke service. Gunakan dependency injection melalui constructor dan `private readonly` untuk dependency service.
- Application service tenant-owned wajib menerima tenant context dari boundary yang terpercaya dan meneruskannya secara eksplisit ke query/transaction. Repository lookup hanya berdasarkan `id` tanpa `tenant_id` dilarang untuk resource tenant-owned.
- Validasi input di batas HTTP dengan DTO/schema dan tipe yang jelas. Jika memilih Zod dengan `nestjs-zod`, pastikan dependensinya tersedia atau pilihan validasi memang termasuk cakupan fitur. Gunakan exception NestJS yang tepat untuk error domain/HTTP, bukan respons error ad hoc.
- Gunakan nama file `kebab-case`, class `PascalCase`, method `camelCase`, tipe eksplisit pada kontrak penting, dan `import type` bila aman untuk metadata decorator. Ikuti alias yang benar-benar dikonfigurasi di repository ini; import relatif ESM saat ini memakai ekstensi `.js`.
- Pertahankan format lokal (`.prettierrc`: single quote dan semicolon). Jangan mengandalkan import langsung dari repository frontend.
