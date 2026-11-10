# Customer Ordering Backend (`v0.3.0`)

Dokumen ini menjelaskan vertical slice pemesanan pelanggan yang tersedia pada milestone `v0.3.0`. Perubahan tetap memakai `/api/v1` dan response envelope `{ success, data, meta, error }`.

## Alur

1. Pelanggan membuka URL dari token QR meja dan membaca `/public/catalog`.
2. Pelanggan mengirim `POST /public/tables/:tableToken/orders` dengan `Idempotency-Key` UUID v4.
3. Backend mengunci meja serta master menu/opsi, memvalidasi availability dan kebutuhan BOM jika menu inventory-tracked, menghitung subtotal dan pajak basis points dengan `BigInt`, lalu menyimpan snapshot historis.
4. Cash dimulai sebagai `pending_payment`; QRIS dimulai sebagai `pending_proof` dan hanya tersedia jika QRIS static telah dikonfigurasi.
5. Pelanggan membaca `GET /public/orders/:orderToken`; Cashier membaca queue/detail melalui `GET /orders` dan `GET /orders/:id`.
6. Scheduler setiap menit dan lazy expiry mengubah order yang melewati batas menjadi `expired`.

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

Response mengembalikan tracking token, invoice `YYYYMMDD-####` berdasarkan timezone restoran, meja snapshot, item/opsi snapshot, subtotal, `taxRateBps`, pajak, total, status, `expiresAt`, serta instruksi QRIS sementara bila metode pembayaran QRIS.

## Idempotency dan concurrency

`Idempotency-Key` wajib berupa UUID v4. Fingerprint request disimpan 24 jam dalam transaction yang sama dengan order, invoice counter, history, dan audit. Replay payload identik mengembalikan response `201` yang sama dan header `X-Idempotent-Replay: true`; payload berbeda menghasilkan `409 IDEMPOTENCY_KEY_REUSED`. Counter invoice dilindungi row lock dan order pending dibatasi tiga per meja.

## QRIS static

Owner/Admin meminta presigned PUT lima menit melalui `/restaurant-config/qris-image-upload`, mengunggah PNG/JPEG/WebP maksimal 5 MB dan 4096×4096, lalu memanggil `/restaurant-config/qris-image-confirm`. Backend memeriksa content type S3, magic bytes, ukuran aktual, pixel limit, decode QR, struktur EMVCo/QRIS, CRC, dan menolak point-of-initiation dynamic. URL hasil download hanya berlaku 15 menit dan payload QRIS disimpan sebagai data konfigurasi, bukan secret.

## PII dan batas milestone

Telepon tidak ditulis ke log atau audit metadata dan hanya ditampilkan penuh pada detail Cashier; queue menampilkan nomor tersamarkan. Tidak ada anonymization otomatis. Milestone `v0.4.0` menambahkan snapshot kebutuhan bahan dan pemeriksaan stok tanpa reservasi atau pemotongan. Milestone ini belum mencakup payment proof, perubahan `Paid`, stock consumption/HPP, fulfillment, void, manual Cashier order, realtime event, transactional outbox, atau frontend implementation.
