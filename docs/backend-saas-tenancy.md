# SaaS Tenancy Contract

Status: target implementasi `v0.6.0`; belum tersedia pada code/migration `v0.5.0`.

Dokumen ini mendefinisikan batas minimum agar backend aman melayani lebih dari satu tenant. Banyu Bening Resto menjadi tenant awal untuk seluruh data legacy. Pada baseline, satu tenant mewakili satu bisnis/restoran. Platform Admin global dan pengelolaan lifecycle tenant adalah scope aktif; multi-outlet, billing, tenant switcher, user lintas tenant, serta impersonation tetap memerlukan kontrak terpisah.

## Model tenant

Tabel `tenants` menjadi root kepemilikan dengan field minimum:

- UUID `id`;
- `name` untuk identitas akun bisnis;
- `slug` lowercase yang global-unique untuk hostname `{slug}.apps.com`;
- status `active | inactive`;
- `created_at` dan `updated_at`.

Nama publik restoran, kota, timezone, QR base URL, dan konfigurasi operasional tetap berada pada `restaurant_config`, tepat satu row per tenant. Slug dinormalisasi server-side, tidak boleh memakai nama reserved seperti `admin`, `www`, atau `api`, dan tidak dipakai ulang secara diam-diam setelah tenant dinonaktifkan. Subscription dan lifecycle delete tidak ditambahkan sebelum kontraknya disepakati. Tenant tidak di-hard-delete; tenant inactive tidak dapat menjalankan request staff atau public flow baru.

Tambahkan `tenant_domains` sebagai mapping deployment:

- UUID `id` dan `tenant_id`;
- `hostname` global-unique yang dinormalisasi lowercase/IDNA tanpa scheme, port, path, atau trailing dot;
- kind `subdomain | custom`;
- status `pending | active | disabled`;
- `is_primary`, verification timestamp/actor, serta timestamps.

Satu tenant dapat memiliki alias, tetapi hanya satu primary hostname. Apex customer, `admin`, `api`, `www`, dan hostname infrastructure lain reserved. DNS, ownership domain, certificate, dan pemasangan domain pada hosting diverifikasi manual; aplikasi hanya mengaktifkan mapping setelah verifikasi tersebut selesai.

## Topologi hostname dan codebase

Tiga surface resmi dilayani oleh satu frontend codebase/build:

- public customer pada apex seperti `apps.com`;
- Platform Admin global pada hostname khusus seperti `admin.apps.com`;
- staff/backoffice tenant pada `{tenantSlug}.apps.com` atau custom domain tenant.

Backend tetap satu codebase dan canonical domain seperti `api.apps.com`. Browser production memanggil relative `/api/v1/...` pada hostname frontend; rewrite meneruskan request tersebut ke canonical API. Pola ini membuat subdomain maupun custom domain tetap same-origin dari perspektif browser dan tidak bergantung pada third-party cookie.

DNS record, wildcard/custom hostname, certificate, dan provisioning domain dikelola manual di luar aplikasi. Backend tidak memanggil DNS provider. Aplikasi menyimpan slug serta `tenant_domains`, melakukan hostname resolution, dan menolak host unknown, pending, reserved, malformed, atau tenant inactive.

Original frontend hostname harus dibaca dari metadata canonical yang ditambahkan ingress/rewrite tepercaya. Ingress wajib menghapus nilai forwarded dari client lalu menulis ulang `X-Forwarded-Host`/`Forwarded`; backend hanya mempercayainya dari proxy yang dikonfigurasi. Public QR di apex tetap memperoleh tenant dari table/order token. Tenant surface memetakan hostname aktif ke tenant lalu memastikan session staff terikat ke tenant yang sama. Platform surface hanya menerima platform session/capability.

Tambahkan bootstrap `GET /api/v1/public/host-context` yang menyelesaikan original frontend hostname dan mengembalikan hanya surface (`public | platform | tenant`) serta identitas/branding tenant yang aman bila relevan. Endpoint tidak menerima hostname dari query/body, tidak memberi authorization, memakai `Cache-Control: no-store`, dan menyamakan unknown/pending/disabled menjadi `404 HOST_NOT_CONFIGURED`. Frontend memanggilnya saat startup sehingga custom domain tidak memerlukan bundle khusus.

## Resolusi tenant dan login

- Staff memperoleh `tenantId` dari session aktif yang telah diverifikasi ke database. JWT boleh membawa claim tenant untuk routing, tetapi claim tersebut selalu dicocokkan dengan session dan user aktif.
- Guest memperoleh tenant dari table token atau order tracking token yang dipetakan server-side. Client tidak memilih tenant.
- Platform Admin memperoleh global platform identity dari session dan capability terpisah; account tersebut tidak memiliki `tenant_id` dan tidak otomatis memperoleh akses ke data operasional/PII tenant.
- `tenant_id` dari body, query, path bebas, local storage, atau header seperti `X-Tenant-Id` tidak pernah menjadi bukti akses.
- Resource tenant lain dikembalikan dengan bentuk not-found yang sama seperti resource yang tidak ada. Public flow tetap memakai `TABLE_NOT_FOUND` atau `ORDER_NOT_FOUND`; `TENANT_NOT_FOUND` tidak dipakai untuk membocorkan keberadaan tenant.

Untuk migration gate `v0.6.0`, satu user tenant hanya menjadi anggota satu tenant dan email lowercase tetap unik secara global. Keputusan ini mempertahankan kontrak login `{ email, password }` tanpa ambiguity. Platform Admin memakai boundary identity/capability global yang terpisah dari user tenant. Jika produk kelak mengizinkan email yang sama atau satu user pada beberapa tenant, backend harus memperkenalkan membership serta menerbitkan session tenant-bound baru. Mengubah uniqueness email menjadi per-tenant tanpa mengubah login dilarang.

`GET /auth/me` menjadi sumber identitas tenant frontend dan mengembalikan ringkasan aman seperti `id`, `slug`, `name`, dan `status`. Platform surface membutuhkan kontrak identity tersendiri di namespace `/platform/*`. Login tenant inactive tetap memakai error autentikasi generik agar email atau tenant tidak dapat dienumerasi. Request dengan session lama yang sebelumnya valid ditolak `403 TENANT_INACTIVE`, sedangkan public token tenant inactive tetap memakai not-found.

Cookie platform dan tenant harus memakai nama/boundary yang berbeda serta host-only cookie. Jangan memakai `Domain=.apps.com`, karena cookie Platform Admin tidak boleh terkirim ke subdomain tenant. CSRF dan Origin validation dilakukan terhadap surface hostname yang tepat. Same-origin `/api` rewrite adalah jalur browser resmi; direct cross-origin request ke `api.apps.com` hanya untuk diagnostics/non-browser dan bukan fallback autentikasi custom domain.

Rewrite wajib meneruskan method, body, cookie, CSRF header, request ID, dan `Set-Cookie`, serta menonaktifkan cache untuk `/api/*`. Backend tidak pernah menulis atribut cookie `Domain`; browser mengikat host-only cookie ke hostname frontend yang terlihat pada response rewrite.

## Ownership data

Row berikut tenant-owned dan harus memiliki `tenant_id` non-null setelah backfill:

- users, auth sessions, dan audit logs;
- restaurant config, tax rates, categories, menu, option, images, dan tables;
- orders, item/history/snapshot, payments, proof attempts, dan invoice counters;
- ingredients, purchases, stock batches/ledger, recipes, consumption, dan shortage;
- idempotency records, integration outbox, serta reporting snapshot.

`platform_users` dan `platform_auth_sessions`, configuration environment platform, schema migration history, reserved hostname, serta health status provider tetap global. Platform Admin dapat mengelola metadata/lifecycle tenant melalui endpoint platform yang diaudit, tetapi tidak otomatis dapat membaca order, payment proof, PII, atau inventory tenant. Integrasi yang kelak memiliki credential per tenant memerlukan model secret/config terpisah; credential tenant tidak boleh ditaruh pada `tenants` atau dikirim ke client.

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

1. Buat tabel `tenants` dengan slug global-unique/reserved validation dan satu tenant Banyu Bening.
2. Buat `tenant_domains`, mapping subdomain Banyu Bening, dan identity/session Platform Admin.
3. Tambahkan `tenant_id` nullable beserta index pada tabel tenant-owned.
4. Backfill seluruh row legacy, termasuk child/history/outbox, ke tenant awal.
5. Validasi tidak ada null, orphan, atau relasi silang tenant.
6. Ganti singleton/global business unique constraint menjadi tenant-aware constraint dan composite foreign key.
7. Bind user, session, JWT, request context, worker, public token resolver, dan hostname resolver ke tenant.
8. Ubah `tenant_id` menjadi non-null setelah code kompatibel dan pemeriksaan data lulus.
9. Jalankan negative isolation/domain suite sebelum tenant kedua diprovisikan.

Migration harus memperbarui `docs/auth-bootstrap.sql` atau menggantinya dengan prosedur provisioning tenant-aware sebelum schema non-null dirilis. Credential demo lama tidak boleh otomatis dibuat untuk tenant baru.

Platform Admin memprovisikan tenant secara transactional: buat tenant/slug, restaurant config, owner awal, konfigurasi wajib, dan pending domain mapping dalam satu unit kerja yang dapat diaudit. Operasi create/edit/activate/deactivate berada pada namespace platform dan tidak memakai tenant authorization. Self-service signup, billing, impersonation, serta otomatisasi DNS tetap di luar scope.

Pembuatan tenant tidak membuat DNS record atau certificate. Operator bertanggung jawab memasang domain pada deployment frontend, mengarahkan DNS, memastikan certificate aktif, lalu menandai mapping verified. Tenant/domain tidak boleh aktif sebelum hostname mengarah ke deployment yang benar dan smoke test lulus.

## Browser integrations dan local development

S3 presigned request dan Centrifugo dapat tetap diakses langsung oleh browser. Aktivasi custom domain wajib menambahkan exact origin ke S3 CORS dan Centrifugo allowed origins secara manual, lalu menguji upload/download serta realtime. Jika provider tidak dapat mengelola origin dinamis secara aman, gunakan proxy platform pada milestone berikutnya; jangan membuka wildcard credentialed origin.

Satu Vite dev server menerima beberapa hostname loopback:

```text
http://apps.localhost:5173
http://admin.apps.localhost:5173
http://banyu.apps.localhost:5173
http://api.apps.localhost:4050
```

Vite mem-proxy `/api` ke backend lokal agar alur cookie sama dengan production. Gunakan `lvh.me` atau hostname `.test` pada hosts file bila nested localhost tidak didukung. Custom-domain case diuji melalui hostname `.test` terpisah. Daftar allowed host harus eksplisit/suffix development; jangan memakai `allowedHosts: true`. Hostname dipilih saat runtime sehingga penambahan tenant/domain tidak memerlukan rebuild frontend.

## Public catalog, storage, dan realtime

Endpoint `/public/catalog` saat ini tidak memiliki resolver tenant. Public customer berjalan pada apex, sehingga sebelum tenant kedua aktif kontraknya harus diubah menjadi token-scoped, misalnya `GET /public/tables/:tableToken/catalog`, atau memakai resolver server-side lain yang telah disetujui. Query/header tenant bebas bukan solusi.

Object private memakai prefix `tenants/{tenantId}/...`, termasuk menu image, QRIS image, dan payment proof. Database ownership dan prefix diverifikasi sebelum presign, confirm, replace, atau delete; object key dari client tidak dipercaya.

Outbox row membawa `tenant_id`, sedangkan payload event tetap minimal dan tanpa PII. Channel Centrifugo memakai namespace tenant, misalnya `$tenant:{tenantId}:staff:orders` dan `$tenant:{tenantId}:order:{orderId}`. Credential realtime hanya memberi akses ke tenant session/token aktif. Scheduler dan dispatcher boleh memproses banyak tenant dalam satu batch, tetapi setiap claim, lock, mutation, retry, dan cleanup mempertahankan tenant row asal.

## Activation gate

Deployment baru boleh menerima tenant kedua setelah:

- migration dan backfill lulus pada database kosong serta legacy;
- seluruh endpoint staff dan public memiliki tenant resolver terpercaya;
- host resolver membedakan apex public, hostname Platform Admin, dan subdomain tenant; host unknown/reserved serta session yang tidak cocok ditolak;
- public host-context mengembalikan surface/branding yang benar untuk apex, admin, subdomain, serta custom domain tanpa menjadi authorization boundary;
- `tenant_domains` menolak hostname duplicate/reserved dan hanya mapping verified/active yang dapat dipakai;
- cookie, CSRF, CORS/Origin, dan cache dipisahkan antar-surface, terutama agar platform credential tidak pernah terkirim ke tenant host;
- OpenAPI dan frontend types memuat tenant summary yang diperlukan tanpa menjadikan client authority;
- unique constraint, composite FK, invoice, idempotency, audit, outbox, storage, realtime, scheduler, dan reporting telah tenant-aware;
- test membuktikan tenant A tidak dapat membaca, mengubah, menebak, subscribe, replay idempotency, atau memperoleh asset tenant B;
- logout/login antar-tenant membersihkan cache dan persisted state frontend;
- Platform Admin create/edit/activate/deactivate tenant diaudit, tidak memberi akses operasional implisit, dan tidak mengelola DNS;
- same-origin rewrite, host-only cookie, S3 CORS, dan Centrifugo origin lulus pada subdomain serta minimal satu custom domain;
- backup, recovery, dan rollback-forward migration telah direhearsal.

Sampai gate tersebut lulus, dokumentasi SaaS adalah target arsitektur dan deployment tetap hanya aman untuk tenant Banyu Bening.
