import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

export function throwUnique(error: unknown, code: string, message: string) {
  if (
    error &&
    typeof error === 'object' &&
    'driverError' in error &&
    (error.driverError as { code?: string }).code === '23505'
  )
    throw new ConflictException({ code, message });
}

export function ingredientNotFound() {
  return new NotFoundException({
    code: 'INGREDIENT_NOT_FOUND',
    message: 'Bahan tidak ditemukan',
  });
}
export function ingredientInUse() {
  return new ConflictException({
    code: 'INGREDIENT_IN_USE',
    message: 'Bahan masih digunakan dalam resep',
  });
}
export function expiryPolicyConflict() {
  return new ConflictException({
    code: 'EXPIRY_POLICY_CONFLICT',
    message: 'Stok yang ada memerlukan penyesuaian kebijakan kedaluwarsa',
  });
}
export function expiryRequired() {
  return new BadRequestException({
    code: 'EXPIRY_REQUIRED',
    message: 'Tanggal kedaluwarsa wajib diisi untuk bahan ini',
  });
}
export function expiryInvalid() {
  return new BadRequestException({
    code: 'EXPIRY_INVALID',
    message: 'Tanggal kedaluwarsa tidak valid untuk tanggal penerimaan',
  });
}
export function purchaseNotFound() {
  return new NotFoundException({
    code: 'PURCHASE_NOT_FOUND',
    message: 'Pembelian tidak ditemukan',
  });
}
export function purchaseNotEditable() {
  return new ConflictException({
    code: 'PURCHASE_NOT_EDITABLE',
    message: 'Hanya draf pembelian yang dapat diubah',
  });
}
export function purchaseCancelled() {
  return new ConflictException({
    code: 'PURCHASE_CANCELLED',
    message: 'Pembelian sudah dibatalkan',
  });
}
export function purchaseAlreadyReceived() {
  return new ConflictException({
    code: 'PURCHASE_ALREADY_RECEIVED',
    message: 'Pembelian sudah diterima',
  });
}
export function purchaseInvalid() {
  return new BadRequestException({
    code: 'PURCHASE_INVALID',
    message: 'Item pembelian tidak valid',
  });
}
export function idempotencyKeyReused() {
  return new ConflictException({
    code: 'IDEMPOTENCY_KEY_REUSED',
    message: 'Idempotency key sudah dipakai untuk permintaan lain',
  });
}
export function recipeRevisionConflict() {
  return new ConflictException({
    code: 'BOM_REVISION_CONFLICT',
    message: 'Resep sudah diubah; muat ulang data terbaru',
  });
}
export function recipeInvalid(message: string) {
  return new BadRequestException({ code: 'BOM_INVALID', message });
}
