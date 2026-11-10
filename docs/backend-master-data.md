# Backend Master Data Contract — `v0.2.0`

Dokumen ini menjelaskan kontrak backend milestone `v0.2.0`. Sistem tetap single restaurant; tidak ada `tenant_id` atau hard delete master data.

## Ownership

- Owner/Admin membaca dan mengubah konfigurasi restoran serta menjadwalkan tarif pajak.
- Admin mengelola kategori, menu, opsi, gambar, meja, dan rotasi QR.
- Cashier tidak memiliki mutation master data.
- Public catalog dan table resolution tidak memerlukan authentication.

## Tax

Tax disimpan sebagai `rateBps` generik. Tarif efektif dipilih sebagai tarif non-cancelled terbaru dengan `effectiveFrom <= now`. Tarif yang sudah berlaku immutable; tarif masa depan dapat dibatalkan. Harga menu belum termasuk pajak. Order pada milestone berikutnya wajib mengambil snapshot tarif dan nominal pajak.

## Catalog

Menu memakai integer-safe `price`, `isActive`, dan `isAvailable`. Category atau menu nonaktif tidak muncul pada public catalog. Menu aktif tetapi tidak tersedia tetap dikembalikan agar frontend dapat menampilkan status sold out.

Option group memakai `minSelections`/`maxSelections`. Choice memiliki integer-safe `priceDelta`. Group aktif harus memiliki jumlah choice aktif yang memenuhi batas selection.

## Images

Frontend mengompres dan mengonversi gambar ke WebP sebelum meminta presigned PUT URL. Backend tetap memvalidasi prefix object, ukuran maksimum 2 MB, content type, dan magic bytes melalui `file-type`. Storage key hanya digunakan pada flow upload/confirm internal; public catalog tidak membocorkannya dan hanya menerima presigned download URL yang berlaku 15 menit.

`S3_ENDPOINT` digunakan untuk operasi internal dan verifikasi object. `S3_PUBLIC` digunakan untuk presigned URL browser dan fallback ke `S3_ENDPOINT` pada development.

## Tables and public API

QR menyimpan random base64url token yang berlaku sampai rotasi manual. Backend mengembalikan `orderingUrl`; frontend menghasilkan QR binary dan file cetak. `GET /api/v1/public/tables/:token` menyembunyikan perbedaan token invalid dan meja nonaktif dengan `404 TABLE_NOT_FOUND`.

`GET /api/v1/public/catalog` bersifat terbuka, tidak memakai pagination, mengembalikan tarif efektif, menu aktif, opsi aktif, dan item sold out. Response memakai `Cache-Control: no-store`.
