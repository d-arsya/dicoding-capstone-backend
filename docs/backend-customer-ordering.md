# Customer Ordering Backend (`v0.3.0`)

Dokumen ini menjelaskan vertical slice pemesanan pelanggan yang pertama kali tersedia pada milestone `v0.3.0`. Sejak `v0.6.0`, table, catalog, order, payment, snapshot, idempotency, invoice counter, audit, dan scheduler sudah membawa tenant context. Tenant publik selalu diturunkan server-side dari table token atau order tracking token. Kontrak tetap memakai `/api/v1` dan response envelope `{ success, data, meta, error }`.

## Alur

1. Pelanggan membuka URL public customer `www.tumbass.my.id` dari token QR meja. Backend memetakan token tersebut ke meja dan tenant, lalu mengembalikan catalog tenant yang sama; client tidak memilih `tenant_id` dan tidak memerlukan tenant subdomain.
2. Pelanggan mengirim `POST /public/tables/:tableToken/orders` dengan `Idempotency-Key` UUID v4.
3. Backend mengunci meja serta master menu/opsi dalam tenant yang sama, memvalidasi availability dan kebutuhan BOM jika menu inventory-tracked, menghitung subtotal dan pajak basis points dengan `BigInt`, lalu menyimpan snapshot tenant dan nilai historis.
4. Cash dimulai sebagai `pending_payment`; QRIS dimulai sebagai `pending_proof` dan hanya tersedia jika QRIS static telah dikonfigurasi.
5. Pelanggan membaca `GET /public/orders/:orderToken`; Cashier membaca queue/detail melalui `GET /orders` dan `GET /orders/:id`.
6. Scheduler setiap menit dan lazy expiry memproses order tenant-owned secara terukur dan mengubah order yang melewati batas menjadi `expired`; claim/lock worker tidak boleh mencampur tenant.

## Kontrak create order

```json
{
  "customerName": "Arsyad",
  "customerPhone": "081234567890",
  "paymentMethod": "qris",
  "items": [
    {
      "menuItemId": "uuid",
      "quantity": 2,
      "note": "Tanpa bawang",
      "optionChoiceIds": ["uuid"]
    }
  ]
}
```

Telepon lokal `08...` atau `62...` dinormalisasi ke `+62...`; format internasional harus E.164. Harga tidak diterima dari client. Request maksimal 30 baris, quantity 1–20 per baris, total quantity maksimal 100, dan note maksimal 200 karakter.

Response mengembalikan tracking token global-unique dan high-entropy, invoice `YYYYMMDD-####` berdasarkan timezone tenant, meja snapshot, item/opsi snapshot, subtotal, `taxRateBps`, pajak, total, status, `expiresAt`, serta instruksi QRIS tenant sementara bila metode pembayaran QRIS. Global uniqueness diperlukan agar tracking token dapat menemukan order dan tenant secara server-side; tenant ID internal tidak perlu diekspos ke guest.

## Idempotency dan concurrency

`Idempotency-Key` wajib berupa UUID v4. Fingerprint request di-scope oleh tenant, table/actor, dan operation, lalu disimpan 24 jam dalam transaction yang sama dengan order, invoice counter, history, dan audit. Replay payload identik pada scope yang sama mengembalikan response `201` yang sama dan header `X-Idempotent-Replay: true`; payload berbeda menghasilkan `409 IDEMPOTENCY_KEY_REUSED`. Counter invoice unik per `(tenant_id, invoice_date)`, dilindungi row lock, dan order pending dibatasi tiga per meja dalam tenant yang sama.

## QRIS static

Owner/Admin meminta presigned PUT lima menit melalui `/restaurant-config/qris-image-upload` dalam tenant session aktif, mengunggah PNG/JPEG/WebP maksimal 5 MB dan 4096×4096 ke prefix `tenants/{tenantId}/restaurant/qris/...`, lalu memanggil `/restaurant-config/qris-image-confirm`. Backend memeriksa tenant ownership object, content type S3, magic bytes, ukuran aktual, pixel limit, decode QR, struktur EMVCo/QRIS, CRC, dan menolak point-of-initiation dynamic. URL hasil download hanya berlaku 15 menit dan payload QRIS disimpan sebagai data konfigurasi tenant, bukan secret.

## PII dan batas milestone

Telepon tidak ditulis ke log atau audit metadata dan hanya ditampilkan penuh pada detail Cashier tenant yang sama; queue menampilkan nomor tersamarkan. Tidak ada anonymization otomatis. Tracking token tenant A tidak boleh membuka order tenant B, dan respons cross-tenant harus tidak membocorkan keberadaan resource. Milestone `v0.4.0` menambahkan snapshot kebutuhan bahan dan pemeriksaan stok tanpa reservasi atau pemotongan. Milestone ini belum mencakup payment proof, perubahan `Paid`, stock consumption/HPP, fulfillment, void, manual Cashier order, realtime event, transactional outbox, atau frontend implementation.
