import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../src/auth/auth.service.js';
import { UserRole, UserStatus } from '../src/auth/auth.types.js';
import { AuthSessionEntity } from '../src/auth/entities/auth-session.entity.js';
import { AuditLogEntity } from '../src/auth/entities/audit-log.entity.js';
import { UserEntity } from '../src/auth/entities/user.entity.js';

const passwordHash =
  '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy';
const pinHash = '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau';
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

function createHarness() {
  const user: UserEntity = {
    id: '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1001',
    tenantId,
    email: 'owner@banyubening.com',
    displayName: 'Owner',
    role: UserRole.OWNER,
    status: UserStatus.ACTIVE,
    passwordHash,
    pinHash,
    mustChangePassword: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const sessions = new Map<string, AuthSessionEntity>();
  const auditLogs: AuditLogEntity[] = [];
  const sessionRepository = {
    findOne: vi.fn(async (options: { where: Record<string, unknown> }) => {
      const id = options.where.id as string | undefined;
      const userId = options.where.userId as string | undefined;
      const revokedAt = options.where.revokedAt as unknown;
      return Array.from(sessions.values()).find(
        (session) =>
          (!id || session.id === id) &&
          (!userId || session.userId === userId) &&
          (revokedAt === undefined || session.revokedAt === null),
      );
    }),
    create: vi.fn((value: AuthSessionEntity) => value),
    save: vi.fn(async (value: AuthSessionEntity) => {
      sessions.set(value.id, value);
      return value;
    }),
    update: vi.fn(
      async (
        criteria: Record<string, unknown>,
        values: Partial<AuthSessionEntity>,
      ) => {
        let affected = 0;
        for (const session of sessions.values()) {
          const matches =
            (!criteria.id || session.id === criteria.id) &&
            (!criteria.tenantId || session.tenantId === criteria.tenantId);
          if (matches) {
            Object.assign(session, values);
            affected++;
          }
        }
        return { affected, raw: [] };
      },
    ),
  };
  const userRepository = {
    findOne: vi.fn(async (options?: { where?: { email?: string } }) =>
      options?.where?.email && options.where.email !== user.email ? null : user,
    ),
  };
  const auditRepository = {
    create: vi.fn((value: AuditLogEntity) => value),
    save: vi.fn(async (value: AuditLogEntity) => {
      auditLogs.push(value);
      return value;
    }),
  };
  const manager = {
    getRepository: (entity: unknown) => {
      if (entity === UserEntity) return userRepository;
      if (entity === AuthSessionEntity) {
        return {
          ...sessionRepository,
          createQueryBuilder: () => ({
            update: () => ({
              set: (values: Partial<AuthSessionEntity>) => ({
                where: () => ({
                  execute: async () => {
                    for (const session of sessions.values()) {
                      if (!session.revokedAt) {
                        Object.assign(session, values);
                      }
                    }
                  },
                }),
              }),
            }),
          }),
        };
      }
      return auditRepository;
    },
  };
  const dataSource = {
    transaction: async (callback: (value: typeof manager) => unknown) =>
      callback(manager),
  };
  const config = new ConfigService({
    JWT_ACCESS_SECRET: 'access-secret-012345678901234567890123',
    JWT_REFRESH_SECRET: 'refresh-secret-012345678901234567890123',
    JWT_ACCESS_TTL_SECONDS: 1800,
    JWT_REFRESH_TTL_SECONDS: 604800,
    COOKIE_SECURE: false,
    COOKIE_SAME_SITE: 'lax',
  });
  const service = new AuthService(
    dataSource as never,
    userRepository as never,
    sessionRepository as never,
    new JwtService(),
    config as never,
  );
  return { service, sessions, auditLogs, user };
}

describe('AuthService', () => {
  it('creates a session and verifies the access token', async () => {
    const { service, sessions } = createHarness();
    const result = await service.login(
      tenantId,
      { email: 'owner@banyubening.com', password: 'password' },
      'request-1',
    );

    expect(result.user.role).toBe(UserRole.OWNER);
    expect(sessions.size).toBe(1);
    expect(result.cookies).toEqual([
      {
        name: 'access_token',
        value: result.accessToken,
        options: expect.objectContaining({
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/api/v1',
          maxAge: 1800000,
        }),
      },
      {
        name: 'refresh_token',
        value: result.refreshToken,
        options: expect.objectContaining({
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/api/v1/auth',
          maxAge: 604800000,
        }),
      },
    ]);
    const payload = await service.verifyAccessToken(result.accessToken);
    expect(payload.typ).toBe('access');
    await expect(service.getAuthenticatedUser(payload)).resolves.toMatchObject({
      email: 'owner@banyubening.com',
      sessionId: payload.sid,
    });
  });

  it('rotates refresh tokens and revokes a reused token', async () => {
    const { service, sessions } = createHarness();
    const initial = await service.login(
      tenantId,
      { email: 'owner@banyubening.com', password: 'password' },
      null,
    );
    const rotated = await service.refresh(tenantId, initial.refreshToken, null);

    expect(rotated.refreshToken).not.toBe(initial.refreshToken);
    await expect(
      service.refresh(tenantId, initial.refreshToken, null),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'REFRESH_TOKEN_REUSED' }),
    });
    expect(Array.from(sessions.values())[0]?.revokedReason).toBe(
      'refresh_token_reuse',
    );
  });

  it('replaces the previous active session on login', async () => {
    const { service, sessions } = createHarness();
    const first = await service.login(
      tenantId,
      { email: 'owner@banyubening.com', password: 'password' },
      null,
    );
    await service.login(
      tenantId,
      { email: 'owner@banyubening.com', password: 'password' },
      null,
    );

    const oldPayload = await service.verifyAccessToken(first.accessToken);
    await expect(
      service.getAuthenticatedUser(oldPayload),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SESSION_REVOKED' }),
    });
    expect(
      Array.from(sessions.values()).filter((session) => !session.revokedAt),
    ).toHaveLength(1);
  });

  it('revokes the session and returns clear cookie directives on logout', async () => {
    const { service, sessions } = createHarness();
    await service.login(
      tenantId,
      { email: 'owner@banyubening.com', password: 'password' },
      null,
    );
    const sessionId = Array.from(sessions.keys())[0];
    const logoutResult = await service.logout(tenantId, sessionId, null);

    expect(logoutResult.clearCookies).toEqual([
      {
        name: 'access_token',
        options: expect.objectContaining({
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/api/v1',
        }),
      },
      {
        name: 'refresh_token',
        options: expect.objectContaining({
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/api/v1/auth',
        }),
      },
    ]);
    expect(sessions.get(sessionId!)?.revokedReason).toBe('logout');
  });

  it('rejects wrong password, unregistered email, and disabled account with INVALID_CREDENTIALS', async () => {
    const { service, sessions, user } = createHarness();
    await expect(
      service.login(
        tenantId,
        { email: 'owner@banyubening.com', password: 'wrong-password' },
        null,
      ),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'INVALID_CREDENTIALS' },
    });

    await expect(
      service.login(
        tenantId,
        { email: 'missing@banyubening.com', password: 'password' },
        null,
      ),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'INVALID_CREDENTIALS' },
    });

    user.status = UserStatus.DISABLED;
    await expect(
      service.login(
        tenantId,
        { email: 'owner@banyubening.com', password: 'password' },
        null,
      ),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'INVALID_CREDENTIALS' },
    });
    expect(sessions.size).toBe(0);
  });
});
