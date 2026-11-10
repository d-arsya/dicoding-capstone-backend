import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { clearAuthCookies, setAuthCookies } from '../src/auth/auth-cookies.js';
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
  it('uses unprefixed access and refresh cookie names', () => {
    const response = { cookie: vi.fn(), clearCookie: vi.fn() };
    setAuthCookies(response as never, config(), 'access', 'refresh');
    clearAuthCookies(response as never, config());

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
    const service = new CsrfService(config());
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
});
