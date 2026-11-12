# Inventory dan BOM

Milestone backend `v0.4.0` menyediakan fondasi bahan baku, penerimaan pembelian, batch stok, expiry, stock ledger, dan resep/BOM. Implementasi milestone tersebut masih single-tenant; target SaaS mewajibkan `tenant_id` pada ingredient, purchase, batch, ledger, BOM, requirement snapshot, shortage, dan seluruh relasinya.

FEFO, availability, cost, dan HPP selalu dihitung di dalam satu tenant. Identifier tenant lain diperlakukan tidak ditemukan dan composite constraint harus mencegah purchase/BOM/order menunjuk ingredient atau batch tenant lain.

## Batas milestone

- Stok hanya bertambah ketika purchase berstatus `received`.
- Draft purchase dapat diedit atau dibatalkan. Purchase yang sudah diterima immutable sampai stock opname tersedia.
- Quantity disimpan sebagai integer base unit: `gram`, `milliliter`, atau `piece`.
- Cost disimpan sebagai total integer rupiah per batch.
- Expiry dihitung menggunakan timezone tenant; batch tanpa expiry diurutkan terakhir oleh FEFO tenant tersebut.
- Tidak ada opening balance, stock reservation, stock consumption, HPP aktual, atau scheduler inventory.

## Purchase flow

Admin membuat draft pada tenant session aktif dengan `purchasedOn`, item ingredient tenant yang sama, quantity base unit, total cost, dan expiry opsional. `POST /purchases/:id/receive` menerima body `{ receivedAt }` serta header UUID v4 `Idempotency-Key` yang di-scope tenant.

Receive membuat batch dan ledger dalam satu transaction. `receivedAt` boleh backdate sampai `purchasedOn`, tetapi tidak boleh melewati tanggal lokal hari ini. Waktu pencatatan server disimpan terpisah agar backdate tetap dapat diaudit.

Ingredient dengan `requiresExpiry=true` wajib memiliki tanggal expiry. Batch expired tidak dihapus dan tidak dihitung sebagai valid stock.

## BOM

Satu menu memiliki satu BOM mutable dalam tenant yang sama dengan integer `revision`. Penggantian BOM menggunakan `expectedRevision` untuk mencegah lost update. BOM dasar berisi ingredient per porsi dari tenant yang sama; pilihan menu dapat memiliki signed quantity delta untuk menambah atau mengurangi kebutuhan bahan.

BOM nonkosong membuat menu inventory-tracked. BOM kosong mengembalikan menu ke mode manual availability. Pada create order, backend menyimpan snapshot kebutuhan ingredient setelah pilihan pelanggan diterapkan. Snapshot ini melindungi order pending dari perubahan BOM berikutnya.

HPP aktual belum dihitung pada milestone ini. Saat status order menjadi `Paid` pada `v0.5.0`, service FEFO akan mengalokasikan batch dan mengambil biaya historis dari batch tersebut.

## Availability

Menu tanpa BOM mengikuti `isAvailable` manual. Menu dengan BOM mengembalikan `inventoryAvailable` berdasarkan stok tenant yang sama untuk satu porsi BOM dasar dan `effectiveAvailable = isAvailable && inventoryAvailable`. Pilihan pelanggan dan total quantity divalidasi ulang saat create order.

Availability tidak melakukan reservasi. Dua order bersamaan masih dapat lolos pemeriksaan awal; transaksi `Paid` pada milestone berikutnya tetap harus mengunci batch dan menangani kekurangan secara atomik.

## Authorization dan data publik

Owner dapat membaca ingredient, purchase, batch, ledger, dan BOM tenant aktif. Admin dapat membaca serta mengubah resource tenant yang sama. Cashier tidak memiliki akses inventory. Catalog publik hanya menerima status availability efektif tenant hasil resolusi token dan tidak pernah mengekspos quantity, biaya, batch, atau ledger. Test wajib membuktikan credential tenant A tidak dapat menebak atau memutasi ID inventory tenant B.
