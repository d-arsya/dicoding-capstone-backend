import { describe, expect, it } from 'vitest';
import { envSchema } from '../src/config/env.schema.js';

const validEnv = {
  NODE_ENV: 'development',
  PORT: '4050',
  DATABASE_URL: 'postgresql://user:password@localhost:5432/app',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'access-secret-012345678901234567890123',
  JWT_REFRESH_SECRET: 'refresh-secret-012345678901234567890123',
  CSRF_SECRET: 'csrf-secret-012345678901234567890123',
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
};

describe('environment auth validation', () => {
  it('requires all auth secrets', () => {
    const { JWT_ACCESS_SECRET: _ignored, ...missingSecret } = validEnv;
    expect(() => envSchema.parse(missingSecret)).toThrow();
  });

  it('requires secure cross-site cookies in production', () => {
    expect(() =>
      envSchema.parse({
        ...validEnv,
        NODE_ENV: 'production',
      }),
    ).toThrow();
  });

  it('accepts production cookie settings when explicitly secure', () => {
    expect(
      envSchema.parse({
        ...validEnv,
        NODE_ENV: 'production',
        COOKIE_SECURE: 'true',
        COOKIE_SAME_SITE: 'none',
      }).COOKIE_SECURE,
    ).toBe(true);
  });
});
