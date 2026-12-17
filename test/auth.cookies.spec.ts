import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  applyAuthCookies,
  applyClearCookies,
} from '../src/auth/auth-cookies.js';
import { CsrfService } from '../src/auth/csrf.service.js';

function config() {
  return new ConfigService({
    COOKIE_SECURE: false,
    COOKIE_SAME_SITE: 'lax',
    JWT_ACCESS_TTL_SECONDS: 1800,
    JWT_REFRESH_TTL_SECONDS: 604800,
    CSRF_SECRET: 'csrf-secret-012345678901234567890123',
  });
}

describe('auth cookies and CSRF', () => {
  it('applies auth and clear cookie directives using unprefixed names', () => {
    const response = { cookie: vi.fn(), clearCookie: vi.fn() };
    applyAuthCookies(response as never, [
      {
        name: ACCESS_COOKIE,
        value: 'access',
        options: {
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/api/v1',
          maxAge: 1800000,
        },
      },
      {
        name: REFRESH_COOKIE,
        value: 'refresh',
        options: {
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/api/v1/auth',
          maxAge: 604800000,
        },
      },
    ]);
    applyClearCookies(response as never, [
      {
        name: ACCESS_COOKIE,
        options: {
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/api/v1',
        },
      },
      {
        name: REFRESH_COOKIE,
        options: {
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/api/v1/auth',
        },
      },
    ]);

    expect(response.cookie.mock.calls.map(([name]) => name)).toEqual([
      'access_token',
      'refresh_token',
    ]);
    expect(response.clearCookie.mock.calls.map(([name]) => name)).toEqual([
      'access_token',
      'refresh_token',
    ]);
  });

  it('validates a generated double-submit token', () => {
    const service = new CsrfService(config() as never);
    const request = {
      ip: '127.0.0.1',
      cookies: {} as Record<string, string>,
      headers: {} as Record<string, string>,
    } as never as {
      ip: string;
      cookies: Record<string, string>;
      headers: Record<string, string>;
    };
    const response = { cookie: vi.fn() } as never;
    const token = service.generateToken(request as never, response);
    request.cookies.csrf_token = token;
    request.headers['x-csrf-token'] = token;

    expect(service.validate(request as never)).toBe(true);
  });

  it('validates CSRF across rotating proxy NAT IPs on the same host and rejects cross-host tokens', () => {
    const service = new CsrfService(config() as never);
    const generateReq = {
      ip: '54.234.108.71',
      cookies: {} as Record<string, string>,
      headers: { 'x-tumbass-host': 'banyubening-staging.tumbass.my.id' },
    };
    const response = { cookie: vi.fn() } as never;
    const token = service.generateToken(generateReq as never, response);

    const sameHostRotatedIpReq = {
      ip: '13.217.61.162',
      cookies: { csrf_token: token },
      headers: {
        'x-tumbass-host': 'banyubening-staging.tumbass.my.id',
        'x-csrf-token': token,
      },
    };
    expect(service.validate(sameHostRotatedIpReq as never)).toBe(true);

    const crossHostReq = {
      ip: '13.217.61.162',
      cookies: { csrf_token: token },
      headers: {
        'x-tumbass-host': 'other-staging.tumbass.my.id',
        'x-csrf-token': token,
      },
    };
    expect(service.validate(crossHostReq as never)).toBe(false);
  });
});
