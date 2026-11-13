import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../src/config/env.schema.js';
import { PlatformAuthService } from '../src/platform/platform-auth.service.js';

const values = {
  PLATFORM_ADMIN_EMAIL: 'platform@example.test',
  PLATFORM_ADMIN_PASSWORD: 'platform-password-strong',
  PLATFORM_SESSION_SECRET: 'platform-session-secret-012345678901234',
  PLATFORM_SESSION_TTL_SECONDS: 1800,
} as const;

function createService() {
  const config = {
    get: vi.fn((key: keyof typeof values) => values[key]),
  } as unknown as ConfigService<AppEnv, true>;
  const signAsync = vi.fn().mockResolvedValue('signed-platform-session');
  const jwt = {
    signAsync,
  } as unknown as JwtService;

  return { service: new PlatformAuthService(config, jwt), signAsync };
}

describe('PlatformAuthService', () => {
  it('accepts the plaintext password configured in the environment', async () => {
    const { service, signAsync } = createService();

    await expect(
      service.login({
        email: 'platform@example.test',
        password: 'platform-password-strong',
      }),
    ).resolves.toEqual({
      email: 'platform@example.test',
      token: 'signed-platform-session',
    });
    expect(signAsync).toHaveBeenCalledOnce();
  });

  it('rejects a password that does not match the environment', async () => {
    const { service, signAsync } = createService();

    await expect(
      service.login({
        email: 'platform@example.test',
        password: 'wrong-password',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(signAsync).not.toHaveBeenCalled();
  });
});
