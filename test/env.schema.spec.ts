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
  INGRESS_SHARED_SECRET: 'ingress-secret-012345678901234567890',
  PLATFORM_ADMIN_EMAIL: 'platform@example.test',
  PLATFORM_ADMIN_PASSWORD_HASH:
    '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy',
  PLATFORM_SESSION_SECRET: 'platform-secret-012345678901234567890',
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
};

describe('environment auth validation', () => {
  it('requires all auth secrets', () => {
    const { JWT_ACCESS_SECRET: _ignored, ...missingSecret } = validEnv;
    expect(() => envSchema.parse(missingSecret)).toThrow();
  });

  it('requires secure cookies in production', () => {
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
        COOKIE_SAME_SITE: 'lax',
      }).COOKIE_SECURE,
    ).toBe(true);
  });

  it('accepts optional public S3 endpoint and commit metadata', () => {
    const parsed = envSchema.parse({
      ...validEnv,
      APP_COMMIT_SHA: 'abc123',
      S3_PUBLIC: 'https://s3.example.test',
    });
    expect(parsed.APP_COMMIT_SHA).toBe('abc123');
    expect(parsed.S3_PUBLIC).toBe('https://s3.example.test');
  });

  it('keeps remote database reset disabled by default', () => {
    const parsedDefaults = envSchema.parse(validEnv);
    expect(parsedDefaults.ALLOW_REMOTE_DATABASE_RESET).toBe(false);
    expect(parsedDefaults.ALLOW_PRODUCTION_DATABASE_RESET).toBe(false);
    expect(
      envSchema.parse({
        ...validEnv,
        ALLOW_REMOTE_DATABASE_RESET: 'true',
      }).ALLOW_REMOTE_DATABASE_RESET,
    ).toBe(true);
  });

  it('rejects an invalid public S3 endpoint', () => {
    expect(() =>
      envSchema.parse({ ...validEnv, S3_PUBLIC: 'not-a-url' }),
    ).toThrow();
  });
});
