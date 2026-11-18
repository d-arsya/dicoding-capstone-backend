import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

export function idempotencyReused() {
  return new ConflictException({
    code: 'IDEMPOTENCY_KEY_REUSED',
    message: 'Idempotency key sudah dipakai untuk permintaan lain',
  });
}
export function paymentMethodMismatch() {
  return new ConflictException({
    code: 'PAYMENT_METHOD_MISMATCH',
    message: 'Metode pembayaran tidak sesuai untuk tindakan ini',
  });
}
export function paymentAlreadySettled() {
  return new ConflictException({
    code: 'PAYMENT_ALREADY_SETTLED',
    message: 'Pembayaran sudah diselesaikan',
  });
}
export function paymentNotPayable() {
  return new ConflictException({
    code: 'PAYMENT_NOT_PAYABLE',
    message: 'Pembayaran belum siap dikonfirmasi',
  });
}
export function orderExpired() {
  return new ConflictException({
    code: 'ORDER_EXPIRED',
    message: 'Pesanan sudah kedaluwarsa',
  });
}
export function proofAttemptLimit() {
  return new ConflictException({
    code: 'PAYMENT_PROOF_ATTEMPT_LIMIT',
    message: 'Batas unggah bukti pembayaran sudah tercapai',
  });
}
export function proofNotReviewable() {
  return new ConflictException({
    code: 'PAYMENT_PROOF_NOT_REVIEWABLE',
    message: 'Bukti pembayaran tidak dapat ditinjau',
  });
}
export function proofNotFound() {
  return new NotFoundException({
    code: 'PAYMENT_PROOF_NOT_FOUND',
    message: 'Bukti pembayaran tidak ditemukan',
  });
}
export function proofInvalid() {
  return new ConflictException({
    code: 'PAYMENT_PROOF_INVALID',
    message: 'Bukti pembayaran tidak valid',
  });
}
export function invalidTransition() {
  return new ConflictException({
    code: 'ORDER_STATUS_TRANSITION_INVALID',
    message: 'Perubahan status pesanan tidak valid',
  });
}
export function restaurantNotReady() {
  return new ServiceUnavailableException({
    code: 'RESTAURANT_NOT_READY',
    message: 'Konfigurasi restoran belum siap',
  });
}
export function s3Unavailable() {
  return new ServiceUnavailableException({
    code: 'S3_UNAVAILABLE',
    message: 'Penyimpanan file tidak tersedia',
  });
}
