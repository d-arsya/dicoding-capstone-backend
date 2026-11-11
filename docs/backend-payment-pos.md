# Payment dan Core POS (`v0.5.0`)

Milestone ini menambahkan settlement Tunai/QRIS manual, konsumsi batch FEFO, snapshot HPP aktual, fulfillment Cashier, transactional outbox, dan invalidation realtime. Semua endpoint tetap memakai `/api/v1` serta envelope `{ success, data, meta, error }`.

## Pembayaran

- Tunai dibuat `pending_payment` dan hanya menjadi `paid` setelah Cashier mengonfirmasi.
- QRIS dibuat `pending_proof`; pelanggan meminta presigned upload URL, mengunggah JPEG/PNG/WebP maksimal 5 MB, lalu melakukan confirm.
- Backend memverifikasi private object, MIME, magic bytes, ukuran, dan dimensi maksimal 4096×4096.
- Cashier wajib mencocokkan proof dengan mutasi pada aplikasi merchant/bank eksternal sebelum menerima. Backend mencatat pernyataan tersebut, bukan hasil integrasi bank.
- Proof memiliki maksimal tiga attempt. Penolakan pertama/kedua mengembalikan status `rejected` dan memulai ulang expiry. Penolakan ketiga mengubah order menjadi `expired`.
- Tracking order mengembalikan riwayat attempt dan flag `canResubmitPaymentProof` agar pelanggan tidak menebak status retry.
- Expiry dijeda ketika proof berstatus `pending_verification`. Bukti yang sudah dikonfirmasi tidak dihapus otomatis dan seluruh akses download memakai URL sementara yang diaudit.

## Settlement dan stok

Settlement mengunci order, payment, snapshot bahan, dan batch dalam satu transaksi. Batch diurutkan FEFO berdasarkan expiry, `receivedAt`, dan ID. Cost partial batch dibagi dengan pembulatan integer dan konsumsi terakhir mengambil seluruh sisa cost.

Jika stok tidak mencukupi, order tetap menjadi `paid`; stok yang tersedia dikonsumsi dan kekurangan dicatat pada `inventory_shortages`. Tidak ada saldo batch negatif. HPP ditandai tidak lengkap bila ada shortage, menu tidak dilacak inventory, atau snapshot lama tidak tersedia.

Tax rate, subtotal, pajak, dan grand total tetap memakai snapshot saat order dibuat. HPP baru tersedia setelah settlement.

## Fulfillment

Cashier dapat menjalankan status maju:

```text
paid → processing → ready → delivered
```

Setiap perubahan dicatat pada `order_status_history`, audit log, dan outbox. Shift, void, refund, struk, dan KDS belum termasuk.

## Realtime

Outbox ditulis dalam transaksi domain dan dikirim ke Centrifugo secara at-least-once. Event hanya berisi `eventId`, tipe, order ID, dan `updatedAt`; REST tetap sumber kebenaran.

- `$staff:orders` untuk antrean Cashier.
- `$order:{orderId}` untuk pelanggan yang memiliki tracking token.
- Connection/subscription JWT berlaku lima menit.
- Jika Centrifugo down, transaksi bisnis tetap berhasil dan frontend menggunakan REST/polling.

Environment tambahan:

```text
CENTRIFUGO_PUBLIC_URL
CENTRIFUGO_TOKEN_SECRET
```

Proof payment, storage key, tracking token, telepon, dan credential tidak boleh muncul pada event atau log.

## Known limitations

- Proof tidak memiliki penghapusan otomatis; lifecycle storage harus dikelola secara operasional.
- Pending verification dapat menunggu tanpa batas sampai Cashier meninjau.
- Shortage menunggu Stock Opname pada `v0.7.0`.
- Realtime bersifat invalidation hint dan at-least-once; client wajib refetch state.
- Belum ada shift, void, refund, receipt, KDS, split bill, atau payment gateway.
