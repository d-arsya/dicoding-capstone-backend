import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { doubleCsrf, type DoubleCsrfUtilities } from 'csrf-csrf';

@Injectable()
export class CsrfService {
  private readonly utilities: DoubleCsrfUtilities;

  constructor(config: ConfigService) {
    const secure = config.getOrThrow<boolean>('COOKIE_SECURE');
    const sameSite = config.getOrThrow<'lax' | 'strict' | 'none'>(
      'COOKIE_SAME_SITE',
    );
    const secret = config.getOrThrow<string>('CSRF_SECRET');

    this.utilities = doubleCsrf({
      getSecret: () => secret,
      getSessionIdentifier: (request) => request.ip ?? 'anonymous',
      cookieName: 'csrf_token',
      cookieOptions: {
        secure,
        httpOnly: true,
        sameSite,
        path: '/api/v1',
      },
      getCsrfTokenFromRequest: (request) => request.headers['x-csrf-token'],
      errorConfig: {
        statusCode: 403,
        code: 'CSRF_INVALID',
        message: 'Invalid CSRF token',
      },
    });
  }

  generateToken(request: Request, response: Response): string {
    return this.utilities.generateCsrfToken(request, response);
  }

  validate(request: Request): boolean {
    return this.utilities.validateRequest(request);
  }
}
