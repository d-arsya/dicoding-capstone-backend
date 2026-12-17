import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { doubleCsrf, type DoubleCsrfUtilities } from 'csrf-csrf';
import type { AppEnv } from '../config/env.schema.js';

function headerValue(
  request: Pick<Request, 'headers'>,
  name: string,
): string | undefined {
  const raw = request.headers?.[name];
  if (Array.isArray(raw)) return raw[0]?.trim() || undefined;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

function sessionIdentifier(request: Request): string {
  // Edge/serverless proxies (e.g. Vercel -> Cloud Run) rotate egress NAT IPs across requests;
  // binding CSRF HMAC to request.ip breaks consecutive SPA mutations. Scope to the verified host.
  const rawHost =
    headerValue(request, 'x-tumbass-host') ??
    headerValue(request, 'host') ??
    'tumbass';
  return rawHost.split(':')[0]?.toLowerCase() || 'tumbass';
}

@Injectable()
export class CsrfService {
  private readonly utilities: DoubleCsrfUtilities;

  constructor(config: ConfigService<AppEnv, true>) {
    const secure = config.get('COOKIE_SECURE');
    const sameSite = config.get('COOKIE_SAME_SITE');
    const secret = config.get('CSRF_SECRET');

    this.utilities = doubleCsrf({
      getSecret: () => secret,
      getSessionIdentifier: sessionIdentifier,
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
        message: 'Token CSRF tidak valid',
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
