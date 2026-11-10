import type { ConfigService } from '@nestjs/config';
import type { Response } from 'express';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

export function setAuthCookies(
  response: Response,
  config: ConfigService,
  accessToken: string,
  refreshToken: string,
): void {
  const secure = config.getOrThrow<boolean>('COOKIE_SECURE');
  const sameSite = config.getOrThrow<'lax' | 'strict' | 'none'>(
    'COOKIE_SAME_SITE',
  );
  const accessTtl = config.getOrThrow<number>('JWT_ACCESS_TTL_SECONDS');
  const refreshTtl = config.getOrThrow<number>('JWT_REFRESH_TTL_SECONDS');

  response.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api/v1',
    maxAge: accessTtl * 1000,
  });
  response.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api/v1/auth',
    maxAge: refreshTtl * 1000,
  });
}

export function clearAuthCookies(
  response: Response,
  config: ConfigService,
): void {
  const secure = config.getOrThrow<boolean>('COOKIE_SECURE');
  const sameSite = config.getOrThrow<'lax' | 'strict' | 'none'>(
    'COOKIE_SAME_SITE',
  );
  const options = { httpOnly: true, secure, sameSite } as const;
  response.clearCookie(ACCESS_COOKIE, { ...options, path: '/api/v1' });
  response.clearCookie(REFRESH_COOKIE, { ...options, path: '/api/v1/auth' });
}
