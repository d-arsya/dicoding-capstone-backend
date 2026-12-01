import { NotFoundException } from '@nestjs/common';

export function complaintNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'COMPLAINT_NOT_FOUND',
    message: 'Keluhan tidak ditemukan',
  });
}
