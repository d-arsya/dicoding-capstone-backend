import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

export function tableNotFound() {
  return new NotFoundException({
    code: 'TABLE_NOT_FOUND',
    message: 'Meja tidak ditemukan',
  });
}
export function chatbotDisabled() {
  return new ForbiddenException({
    code: 'CHATBOT_DISABLED',
    message: 'Chatbot tidak aktif untuk restoran ini',
  });
}
export function chatbotNotConfigured() {
  return new ServiceUnavailableException({
    code: 'CHATBOT_NOT_CONFIGURED',
    message: 'Chatbot belum dikonfigurasi',
  });
}
export function restaurantNotReady() {
  return new ServiceUnavailableException({
    code: 'RESTAURANT_NOT_READY',
    message: 'Konfigurasi pajak restoran belum siap',
  });
}
export function chatbotServiceUnauthorized() {
  return new UnauthorizedException({
    code: 'CHATBOT_SERVICE_UNAUTHORIZED',
    message: 'Layanan chatbot tidak terautentikasi',
  });
}
export function chatSessionExpired() {
  return new UnauthorizedException({
    code: 'CHAT_SESSION_EXPIRED',
    message: 'Sesi chat sudah kedaluwarsa',
  });
}
export function chatSessionInvalid() {
  return new UnauthorizedException({
    code: 'CHAT_SESSION_INVALID',
    message: 'Sesi chat tidak valid',
  });
}
export function chatSessionRevoked() {
  return new UnauthorizedException({
    code: 'CHAT_SESSION_REVOKED',
    message: 'Sesi chat tidak berlaku lagi',
  });
}
export function chatbotUpstreamUnavailable() {
  return new ServiceUnavailableException({
    code: 'UPSTREAM_UNAVAILABLE',
    message: 'Asisten sedang tidak tersedia',
  });
}
