# SaaS Tenancy Contract

Status: fondasi `v0.6.0` telah dirilis; migration production dan activation gate tenant kedua tetap prosedur manual yang belum boleh diasumsikan selesai.

Dokumen ini mendefinisikan batas minimum agar backend aman melayani lebih dari satu tenant. Banyu Bening Resto menjadi tenant awal untuk seluruh data legacy. Pada baseline, satu tenant mewakili satu bisnis/restoran. Platform Admin global dan pengelolaan lifecycle tenant adalah scope aktif; multi-outlet, billing, tenant switcher, user lintas tenant, serta impersonation tetap memerlukan kontrak terpisah.

## Model tenant

Tabel `tenants` menjadi root kepemilikan dengan field minimum:

- UUID `id`;
- `name` untuk identitas akun bisnis;
- `slug` lowercase yang global-unique untuk identitas tenant;
- `hostname` global-unique untuk satu hostname aktif;
- status `pending | active | inactive`;
- `created_at` dan `updated_at`.

Nama publik restoran, kota, timezone, QR base URL, dan konfigurasi operasional berada pada row `tenants` yang sama; tabel `restaurant_config` legacy di-rename. Slug dan hostname dinormalisasi server-side. Hostname public, platform, API, dan infrastructure lain reserved. Tenant tidak di-hard-delete; tenant inactive tidak dapat menjalankan request staff atau public flow baru.

Milestone ini sengaja tidak memakai `tenant_domains`: satu tenant memiliki tepat satu hostname aktif. Pergantian ke custom domain mengganti field tersebut setelah DNS, ownership, certificate, pemasangan Vercel, dan API smoke test diverifikasi manual. Alias dan beberapa hostname aktif adalah scope terpisah.

## Topologi hostname dan codebase

Tiga surface resmi dilayani oleh satu frontend codebase/build:

- public customer pada `www.tumbass.my.id`;
- Platform Admin global pada `admin.tumbass.my.id`;
- staff/backoffice tenant awal pada `banyubening.tumbass.my.id` atau custom domain tenant.

Backend tetap satu codebase pada `api.tumbass.my.id`. Browser production memanggil relative `/api/v1/...`; Vercel Function menghapus header host buatan client, lalu menandatangani hostname, timestamp, method, dan path sebelum meneruskan request. Backend memvalidasi HMAC dan masa berlakunya sebelum memilih surface.

DNS record, custom hostname, certificate, dan provisioning domain dikelola manual di luar aplikasi. Backend tidak memanggil DNS provider. Aplikasi menyimpan hostname pada tenant dan menolak host unknown, pending, reserved, malformed, atau tenant inactive.

Original frontend hostname berasal dari header ingress bertanda tangan, bukan `X-Forwarded-Host` client. Public QR tetap memperoleh tenant dari table/order token. Tenant surface memetakan hostname aktif ke tenant lalu memastikan session staff terikat ke tenant yang sama. Platform surface hanya menerima platform session.

Tambahkan bootstrap `GET /api/v1/public/host-context` yang menyelesaikan original frontend hostname dan mengembalikan hanya surface (`public | platform | tenant`) serta identitas/branding tenant yang aman bila relevan. Endpoint tidak menerima hostname dari query/body, tidak memberi authorization, memakai `Cache-Control: no-store`, dan menyamakan unknown/pending/disabled menjadi `404 HOST_NOT_CONFIGURED`. Frontend memanggilnya saat startup sehingga custom domain tidak memerlukan bundle khusus.

## Resolusi tenant dan login

- Staff memperoleh `tenantId` dari session aktif yang telah diverifikasi ke database. JWT boleh membawa claim tenant untuk routing, tetapi claim tersebut selalu dicocokkan dengan session dan user aktif.
- Guest memperoleh tenant dari table token atau order tracking token yang dipetakan server-side. Client tidak memilih tenant.
- Platform Admin memperoleh global platform identity dari session dan capability terpisah; account tersebut tidak memiliki `tenant_id` dan tidak otomatis memperoleh akses ke data operasional/PII tenant.
- `tenant_id` dari body, query, path bebas, local storage, atau header seperti `X-Tenant-Id` tidak pernah menjadi bukti akses.
- Resource tenant lain dikembalikan dengan bentuk not-found yang sama seperti resource yang tidak ada. Public flow tetap memakai `TABLE_NOT_FOUND` atau `ORDER_NOT_FOUND`; `TENANT_NOT_FOUND` tidak dipakai untuk membocorkan keberadaan tenant.

Untuk migration gate `v0.6.0`, satu user tenant hanya menjadi anggota satu tenant dan email lowercase tetap unik secara global. Keputusan ini mempertahankan kontrak login `{ email, password }` tanpa ambiguity. Platform Admin memakai boundary identity/capability global yang terpisah dari user tenant. Jika produk kelak mengizinkan email yang sama atau satu user pada beberapa tenant, backend harus memperkenalkan membership serta menerbitkan session tenant-bound baru. Mengubah uniqueness email menjadi per-tenant tanpa mengubah login dilarang.

`GET /auth/me` menjadi sumber identitas tenant frontend dan mengembalikan ringkasan aman seperti `id`, `slug`, `name`, dan `status`. Platform surface membutuhkan kontrak identity tersendiri di namespace `/platform/*`. Login tenant inactive tetap memakai error autentikasi generik agar email atau tenant tidak dapat dienumerasi. Request dengan session lama yang sebelumnya valid ditolak `403 TENANT_INACTIVE`, sedangkan public token tenant inactive tetap memakai not-found.

Cookie platform dan tenant memakai nama/boundary yang berbeda serta host-only cookie. Jangan memakai `Domain=.tumbass.my.id`. CSRF dan Origin validation dilakukan terhadap surface hostname yang tepat. Same-origin `/api` proxy adalah jalur browser resmi; direct cross-origin request ke `api.tumbass.my.id` bukan fallback autentikasi custom domain.

Rewrite wajib meneruskan method, body, cookie, CSRF header, request ID, dan `Set-Cookie`, serta menonaktifkan cache untuk `/api/*`. Backend tidak pernah menulis atribut cookie `Domain`; browser mengikat host-only cookie ke hostname frontend yang terlihat pada response rewrite.

## Ownership data

Row berikut tenant-owned dan harus memiliki `tenant_id` non-null setelah backfill:

- users, auth sessions, dan audit logs;
- restaurant config, tax rates, categories, menu, option, images, dan tables;
- orders, item/history/snapshot, payments, proof attempts, dan invoice counters;
- ingredients, purchases, stock batches/ledger, recipes, consumption, dan shortage;
- idempotency records, integration outbox, serta reporting snapshot.

Identity dan session Platform Admin berasal dari environment/JWT tanpa tabel user platform. Schema migration history, reserved hostname, serta health status provider tetap global. Platform Admin dapat mengelola metadata/lifecycle tenant melalui endpoint platform yang diaudit, tetapi tidak otomatis dapat membaca order, payment proof, PII, atau inventory tenant.

Aturan database:

- business uniqueness di-scope tenant, misalnya category name, table code, dan invoice sequence;
- email user tetap global-unique selama kontrak login baseline belum berubah;
- table token dan order tracking token tetap global-unique serta high-entropy karena keduanya harus menemukan tenant sebelum tenant context tersedia;
- parent berisiko tinggi memiliki `UNIQUE (tenant_id, id)` dan child memakai composite foreign key `(tenant_id, parent_id)`;
- lookup, update, delete, row lock, aggregate, dan pagination selalu menyertakan tenant context;
- transaction uang/stok gagal bila row yang disentuh tidak seluruhnya berasal dari tenant yang sama;
- PostgreSQL RLS dapat ditambahkan sebagai defense-in-depth kemudian, tetapi tidak menggantikan application scoping dan constraint.

## Migrasi data legacy

Migrasi dilakukan secara additive dan direhearsal pada database kosong serta salinan development yang memiliki data `v0.5.0`:

1. Rename konfigurasi legacy menjadi `tenants`, tambahkan slug/hostname/status, dan backfill Banyu Bening.
2. Tambahkan identity/session Platform Admin dari environment serta audit persisten.
3. Tambahkan `tenant_id` nullable beserta index pada tabel tenant-owned.
4. Backfill seluruh row legacy, termasuk child/history/outbox, ke tenant awal.
5. Validasi tidak ada null, orphan, atau relasi silang tenant.
6. Ganti singleton/global business unique constraint menjadi tenant-aware constraint dan composite foreign key.
7. Bind user, session, JWT, request context, worker, public token resolver, dan hostname resolver ke tenant.
8. Ubah `tenant_id` menjadi non-null setelah code kompatibel dan pemeriksaan data lulus.
9. Jalankan negative isolation/domain suite sebelum tenant kedua diprovisikan.

Provisioning tenant dan Owner dilakukan melalui Platform Admin setelah migration selesai. Tidak ada SQL bootstrap credential; `migrate:fresh` menghapus data bootstrap legacy dari histori migration sehingga database development fresh dimulai dengan nol tenant.

Platform Admin memprovisikan tenant secara transactional: buat tenant pending beserta Owner awal dan konfigurasi wajib dalam satu unit kerja yang diaudit. Operasi create/edit/activate/deactivate berada pada namespace platform dan tidak memakai tenant authorization. Self-service signup, billing, impersonation, serta otomatisasi DNS tetap di luar scope.

Pembuatan tenant tidak membuat DNS record atau certificate. Operator bertanggung jawab memasang domain pada deployment frontend, mengarahkan DNS, memastikan certificate aktif, lalu menandai mapping verified. Tenant/domain tidak boleh aktif sebelum hostname mengarah ke deployment yang benar dan smoke test lulus.

## Browser integrations dan local development

S3 presigned request dan Centrifugo dapat tetap diakses langsung oleh browser. Aktivasi custom domain wajib menambahkan exact origin ke S3 CORS dan Centrifugo allowed origins secara manual, lalu menguji upload/download serta realtime. Jika provider tidak dapat mengelola origin dinamis secara aman, gunakan proxy platform pada milestone berikutnya; jangan membuka wildcard credentialed origin.

Satu Vite dev server menerima beberapa hostname loopback:

```text
http://www.tumbass.localhost:5173
http://admin.tumbass.localhost:5173
http://banyubening.tumbass.localhost:5173
http://localhost:4050
```

Vite mem-proxy `/api` ke backend lokal agar alur cookie sama dengan production. Gunakan `lvh.me` atau hostname `.test` pada hosts file bila nested localhost tidak didukung. Custom-domain case diuji melalui hostname `.test` terpisah. Daftar allowed host harus eksplisit/suffix development; jangan memakai `allowedHosts: true`. Hostname dipilih saat runtime sehingga penambahan tenant/domain tidak memerlukan rebuild frontend.

## Public catalog, storage, dan realtime

Katalog publik tersedia melalui `GET /public/tables/:tableToken/catalog`. Table token global-unique menemukan tenant server-side; query/header tenant bebas tidak digunakan.

Object private memakai prefix `tenants/{tenantId}/...`, termasuk menu image, QRIS image, dan payment proof. Database ownership dan prefix diverifikasi sebelum presign, confirm, replace, atau delete; object key dari client tidak dipercaya.

Outbox row membawa `tenant_id`, sedangkan payload event tetap minimal dan tanpa PII. Channel Centrifugo memakai namespace tenant, misalnya `$tenant:{tenantId}:staff:orders` dan `$tenant:{tenantId}:order:{orderId}`. Credential realtime hanya memberi akses ke tenant session/token aktif. Scheduler dan dispatcher boleh memproses banyak tenant dalam satu batch, tetapi setiap claim, lock, mutation, retry, dan cleanup mempertahankan tenant row asal.

## Activation gate

Deployment baru boleh menerima tenant kedua setelah:

- migration dan backfill lulus pada database kosong serta legacy;
- seluruh endpoint staff dan public memiliki tenant resolver terpercaya;
- host resolver membedakan apex public, hostname Platform Admin, dan subdomain tenant; host unknown/reserved serta session yang tidak cocok ditolak;
- public host-context mengembalikan surface/branding yang benar untuk apex, admin, subdomain, serta custom domain tanpa menjadi authorization boundary;
- field hostname menolak nilai duplicate/reserved dan hanya tenant aktif yang dapat dipakai;
- cookie, CSRF, CORS/Origin, dan cache dipisahkan antar-surface, terutama agar platform credential tidak pernah terkirim ke tenant host;
- OpenAPI dan frontend types memuat tenant summary yang diperlukan tanpa menjadikan client authority;
- unique constraint, composite FK, invoice, idempotency, audit, outbox, storage, realtime, scheduler, dan reporting telah tenant-aware;
- test membuktikan tenant A tidak dapat membaca, mengubah, menebak, subscribe, replay idempotency, atau memperoleh asset tenant B;
- logout/login antar-tenant membersihkan cache dan persisted state frontend;
- Platform Admin create/edit/activate/deactivate tenant diaudit, tidak memberi akses operasional implisit, dan tidak mengelola DNS;
- same-origin rewrite, host-only cookie, S3 CORS, dan Centrifugo origin lulus pada subdomain serta minimal satu custom domain;
- backup, recovery, dan rollback-forward migration telah direhearsal.

Fondasi SaaS pada kode dan schema sudah aktif. Namun, sampai seluruh gate tersebut lulus pada deployment production, operasional tetap dibatasi pada tenant Banyu Bening dan tidak boleh dinyatakan siap menerima tenant kedua.
