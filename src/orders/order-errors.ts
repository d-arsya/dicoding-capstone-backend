import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

export function tableNotFound() {
  return new NotFoundException({
    code: 'TABLE_NOT_FOUND',
    message: 'Meja tidak ditemukan',
  });
}
export function orderNotFound() {
  return new NotFoundException({
    code: 'ORDER_NOT_FOUND',
    message: 'Pesanan tidak ditemukan',
  });
}
export function pendingLimit() {
  return new ConflictException({
    code: 'TABLE_PENDING_ORDER_LIMIT',
    message: 'Meja ini memiliki terlalu banyak pesanan yang belum dibayar',
  });
}
export function qrisUnavailable() {
  return new ServiceUnavailableException({
    code: 'QRIS_UNAVAILABLE',
    message: 'Pembayaran QRIS tidak tersedia',
  });
}
export function restaurantNotReady() {
  return new ServiceUnavailableException({
    code: 'RESTAURANT_NOT_READY',
    message: 'Konfigurasi restoran belum siap',
  });
}
