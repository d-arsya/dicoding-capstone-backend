import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

export function reviewOrderNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'ORDER_NOT_FOUND',
    message: 'Pesanan tidak ditemukan.',
  });
}

export function reviewOrderNotPaid(): ConflictException {
  return new ConflictException({
    code: 'ORDER_NOT_PAID',
    message: 'Ulasan hanya dapat dikirim untuk pesanan yang sudah dibayar.',
  });
}

export function reviewAlreadyExists(): ConflictException {
  return new ConflictException({
    code: 'REVIEW_ALREADY_EXISTS',
    message: 'Ulasan untuk pesanan ini sudah pernah dikirim.',
  });
}

export function reviewNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'REVIEW_NOT_FOUND',
    message: 'Ulasan tidak ditemukan.',
  });
}

export function reviewCommentEmpty(): BadRequestException {
  return new BadRequestException({
    code: 'REVIEW_COMMENT_EMPTY',
    message: 'Ulasan tanpa komentar tidak memerlukan analisis sentimen.',
  });
}

export function sentimentServiceDisabled(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: 'SENTIMENT_SERVICE_DISABLED',
    message: 'Layanan analisis sentimen belum diaktifkan.',
  });
}
