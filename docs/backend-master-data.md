# Backend Master Data Contract — tenant-aware target

> Catatan tenancy v0.6.0: konfigurasi restoran dan tenant sekarang satu row pada `tenants`, dengan satu hostname aktif. Referensi `tenant_domains` di dokumen ini adalah rancangan lama; custom domain mengganti hostname setelah verifikasi operator.

Dokumen ini mempertahankan perilaku bisnis milestone `v0.2.0` sekaligus menetapkan target migrasi SaaS. Implementasi `v0.2.0` masih single-tenant; target berikutnya memiliki tabel `tenants` dan `tenant_id` non-null pada seluruh master data tenant-owned. Tidak ada hard delete master data.

Pada baseline satu tenant mewakili satu bisnis/restoran. Platform Admin global dapat membuat, mengubah metadata, mengaktifkan, dan menonaktifkan tenant melalui boundary yang diaudit. Multi-outlet, billing, tenant switching lintas membership, serta impersonation belum termasuk kontrak ini. Slug tenant global-unique membentuk `{slug}.apps.com`, sedangkan `tenant_domains` memetakan subdomain/custom domain aktif ke tenant. Pengelolaan DNS, certificate, dan pemasangan domain pada hosting tetap manual di luar aplikasi.

## Tenant ownership

- `restaurant_config`, tax rate, category, menu item, option group/choice, table, image metadata, user/staff, audit, dan resource turunannya dimiliki satu tenant.
- Staff memperoleh tenant dari session tervalidasi; endpoint tidak menerima `tenant_id` client sebagai authorization boundary.
- Unique constraint bisnis di-scope tenant. Relasi parent-child membawa tenant yang sama dan harus ditolak bila cross-tenant.
- Migration legacy membuat tenant Banyu Bening, melakukan backfill, memverifikasi orphan, lalu menerapkan non-null serta tenant-aware constraint.
- Konfigurasi restoran berubah dari singleton global menjadi tepat satu konfigurasi per tenant.

## Ownership

- Owner/Admin membaca dan mengubah konfigurasi restoran tenant aktif serta menjadwalkan tarif pajaknya.
- Admin mengelola kategori, menu, opsi, gambar, meja, dan rotasi QR.
- Cashier tidak memiliki mutation master data.
- Public catalog dan table resolution tidak memerlukan authentication.

## Tax

Tax disimpan sebagai `rateBps` generik per tenant. Tarif efektif dipilih dari tenant yang sama sebagai tarif non-cancelled terbaru dengan `effectiveFrom <= now`. Tarif yang sudah berlaku immutable; tarif masa depan dapat dibatalkan. Harga menu belum termasuk pajak. Order wajib mengambil snapshot tenant, tarif, dan nominal pajak.

## Catalog

Menu memakai integer-safe `price`, `isActive`, dan `isAvailable`. Category atau menu nonaktif tidak muncul pada public catalog tenant tersebut. Menu aktif tetapi tidak tersedia tetap dikembalikan agar frontend dapat menampilkan status sold out. ID menu tenant lain selalu diperlakukan tidak ditemukan.

Option group memakai `minSelections`/`maxSelections`. Choice memiliki integer-safe `priceDelta`. Group aktif harus memiliki jumlah choice aktif yang memenuhi batas selection.

## Images

Frontend mengompres dan mengonversi gambar ke WebP sebelum meminta presigned PUT URL. Backend tetap memvalidasi tenant ownership, prefix `tenants/{tenantId}/menu-images/{menuItemId}/...`, ukuran maksimum 2 MB, content type, dan magic bytes melalui `file-type`. Storage key hanya digunakan pada flow upload/confirm internal; public catalog tidak membocorkannya dan hanya menerima presigned download URL yang berlaku 15 menit.

`S3_ENDPOINT` digunakan untuk operasi internal dan verifikasi object. `S3_PUBLIC` digunakan untuk presigned URL browser dan fallback ke `S3_ENDPOINT` pada development.

## Tables and public API

QR menyimpan random base64url token global-unique dan high-entropy yang berlaku sampai rotasi manual. Global uniqueness diperlukan karena token memetakan meja sekaligus tenant sebelum tenant context tersedia; client tidak mengirim `tenant_id`. Backend mengembalikan `orderingUrl`; frontend menghasilkan QR binary dan file cetak. `GET /api/v1/public/tables/:token` menyembunyikan perbedaan token invalid, tenant inactive, meja nonaktif, dan token tenant lain dengan `404 TABLE_NOT_FOUND` bila tidak ada alasan produk untuk membedakannya.

Catalog publik harus memiliki tenant context yang tidak ambigu. Target yang direkomendasikan adalah catalog melalui table token, misalnya `GET /api/v1/public/tables/:token/catalog`; kontrak `/api/v1/public/catalog` yang masih global pada implementasi lama harus dimigrasikan atau diberi tenant resolver yang tervalidasi sebelum tenant kedua diaktifkan. Response mengembalikan tarif efektif, menu aktif, opsi aktif, dan item sold out hanya dari tenant tersebut serta memakai `Cache-Control: no-store`.
