import { HttpException, type HttpStatus } from '@nestjs/common';

export function authError(
  status: HttpStatus,
  code: string,
  message: string,
): HttpException {
  return new HttpException({ code, message }, status);
}
