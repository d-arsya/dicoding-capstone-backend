import { createHash, randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  IsNull,
  type EntityManager,
  type Repository,
} from 'typeorm';
import type { AppEnv } from '../config/env.schema.js';
import { authError } from './auth-error.js';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  type ClearCookieDirective,
  type CookieDirective,
} from './auth-cookies.js';
import {
  type AccessTokenPayload,
  type AuthenticatedUser,
  type RefreshTokenPayload,
  UserStatus,
} from './auth.types.js';
import { AuthSessionEntity } from './entities/auth-session.entity.js';
import { AuditLogEntity } from './entities/audit-log.entity.js';
import { UserEntity } from './entities/user.entity.js';
import type { ChangePasswordInput, LoginInput } from './auth.schemas.js';

export interface TokenBundle {
  accessToken: string;
  refreshToken: string;
  user: AuthenticatedUser;
  expiresAt: Date;
  cookies: CookieDirective[];
}

export interface ClearCookieResult {
  clearCookies: ClearCookieDirective[];
}

const BCRYPT_COST = 12;

@Injectable()
export class AuthService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlSeconds: number;
  private readonly cookieSecure: boolean;
  private readonly cookieSameSite: 'lax' | 'strict' | 'none';

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(AuthSessionEntity)
    private readonly sessions: Repository<AuthSessionEntity>,
    private readonly jwt: JwtService,
    config: ConfigService<AppEnv, true>,
  ) {
    this.accessSecret = config.get('JWT_ACCESS_SECRET');
    this.refreshSecret = config.get('JWT_REFRESH_SECRET');
    this.accessTtlSeconds = config.get('JWT_ACCESS_TTL_SECONDS');
    this.refreshTtlSeconds = config.get('JWT_REFRESH_TTL_SECONDS');
    this.cookieSecure = config.get('COOKIE_SECURE');
    this.cookieSameSite = config.get('COOKIE_SAME_SITE');
  }

  async login(
    tenantId: string,
    input: LoginInput,
    requestId: string | null,
  ): Promise<TokenBundle> {
    const candidate = await this.users.findOne({
      where: { tenantId, email: input.email },
    });

    if (!candidate || candidate.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Email atau kata sandi tidak valid',
      });
    }

    const passwordMatches = await bcrypt.compare(
      input.password,
      candidate.passwordHash,
    );
    if (!passwordMatches) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Email atau kata sandi tidak valid',
      });
    }

    const sessionId = randomUUID();
    const refreshToken = await this.signRefreshToken(candidate, sessionId);
    const accessToken = await this.signAccessToken(candidate, sessionId);
    const expiresAt = new Date(Date.now() + this.refreshTtlSeconds * 1000);

    await this.dataSource.transaction(async (manager) => {
      const lockedUser = await manager.getRepository(UserEntity).findOne({
        where: { tenantId, id: candidate.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedUser || lockedUser.status !== UserStatus.ACTIVE) {
        throw new UnauthorizedException({
          code: 'INVALID_CREDENTIALS',
          message: 'Email atau kata sandi tidak valid',
        });
      }

      await this.revokeUserSessions(
        manager,
        tenantId,
        candidate.id,
        'login_replaced',
      );
      const session = manager.getRepository(AuthSessionEntity).create({
        id: sessionId,
        tenantId,
        userId: candidate.id,
        refreshTokenHash: this.hashToken(refreshToken),
        expiresAt,
        revokedAt: null,
        revokedReason: null,
        lastUsedAt: null,
      });
      await manager.getRepository(AuthSessionEntity).save(session);
      await this.writeAudit(manager, {
        tenantId,
        actorUserId: candidate.id,
        action: 'auth.login',
        targetType: 'user',
        targetId: candidate.id,
        requestId,
      });
    });

    return {
      accessToken,
      refreshToken,
      user: this.toAuthenticatedUser(candidate, sessionId),
      expiresAt,
      cookies: this.createAuthCookies(accessToken, refreshToken),
    };
  }

  async refresh(
    tenantId: string,
    refreshToken: string | undefined,
    requestId: string | null,
  ): Promise<TokenBundle> {
    if (!refreshToken) {
      throw this.invalidRefreshError();
    }

    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshTokenPayload>(refreshToken, {
        secret: this.refreshSecret,
      });
    } catch {
      throw this.invalidRefreshError();
    }

    if (payload.typ !== 'refresh' || payload.tid !== tenantId) {
      throw this.invalidRefreshError();
    }

    return this.dataSource.transaction(async (manager) => {
      const session = await manager.getRepository(AuthSessionEntity).findOne({
        where: { tenantId, id: payload.sid },
        lock: { mode: 'pessimistic_write' },
      });
      const user = await manager.getRepository(UserEntity).findOne({
        where: { tenantId, id: payload.sub },
        lock: { mode: 'pessimistic_read' },
      });

      if (!session || !user || session.userId !== user.id) {
        throw this.invalidRefreshError();
      }

      if (session.revokedAt) {
        throw authError(401, 'SESSION_REVOKED', 'Sesi sudah tidak aktif');
      }

      if (session.refreshTokenHash !== this.hashToken(refreshToken)) {
        session.revokedAt = new Date();
        session.revokedReason = 'refresh_token_reuse';
        await manager.getRepository(AuthSessionEntity).save(session);
        await this.writeAudit(manager, {
          tenantId,
          actorUserId: user.id,
          action: 'auth.refresh_reuse_detected',
          targetType: 'session',
          targetId: session.id,
          requestId,
        });
        throw authError(
          401,
          'REFRESH_TOKEN_REUSED',
          'Refresh token is no longer valid',
        );
      }

      if (
        user.status !== UserStatus.ACTIVE ||
        session.expiresAt.getTime() <= Date.now()
      ) {
        session.revokedAt = new Date();
        session.revokedReason =
          user.status === UserStatus.ACTIVE ? 'expired' : 'account_disabled';
        await manager.getRepository(AuthSessionEntity).save(session);
        throw this.invalidRefreshError();
      }

      const nextRefreshToken = await this.signRefreshToken(user, session.id);
      const nextAccessToken = await this.signAccessToken(user, session.id);
      const expiresAt = new Date(Date.now() + this.refreshTtlSeconds * 1000);
      session.refreshTokenHash = this.hashToken(nextRefreshToken);
      session.expiresAt = expiresAt;
      session.lastUsedAt = new Date();
      await manager.getRepository(AuthSessionEntity).save(session);
      await this.writeAudit(manager, {
        tenantId,
        actorUserId: user.id,
        action: 'auth.refresh',
        targetType: 'session',
        targetId: session.id,
        requestId,
      });

      return {
        accessToken: nextAccessToken,
        refreshToken: nextRefreshToken,
        user: this.toAuthenticatedUser(user, session.id),
        expiresAt,
        cookies: this.createAuthCookies(nextAccessToken, nextRefreshToken),
      };
    });
  }

  async getAuthenticatedUser(
    payload: AccessTokenPayload,
  ): Promise<AuthenticatedUser> {
    if (payload.typ !== 'access') {
      throw new UnauthorizedException({
        code: 'INVALID_ACCESS_TOKEN',
        message: 'Sesi tidak valid',
      });
    }

    const session = await this.sessions.findOne({
      where: {
        tenantId: payload.tid,
        id: payload.sid,
        userId: payload.sub,
        revokedAt: IsNull(),
      },
    });
    const user = await this.users.findOne({
      where: { tenantId: payload.tid, id: payload.sub },
    });
    if (
      !session ||
      !user ||
      user.status !== UserStatus.ACTIVE ||
      session.expiresAt.getTime() <= Date.now()
    ) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Sesi sudah tidak aktif',
      });
    }

    return this.toAuthenticatedUser(user, session.id);
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.accessSecret,
      });
      if (payload.typ !== 'access') throw new Error('wrong token type');
      return payload;
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_ACCESS_TOKEN',
        message: 'Sesi tidak valid',
      });
    }
  }

  async logout(
    tenantId: string,
    sessionId: string | undefined,
    requestId: string | null,
  ): Promise<ClearCookieResult> {
    if (sessionId) {
      await this.dataSource.transaction(async (manager) => {
        const result = await manager
          .getRepository(AuthSessionEntity)
          .update(
            { tenantId, id: sessionId, revokedAt: IsNull() },
            { revokedAt: new Date(), revokedReason: 'logout' },
          );
        if (result.affected) {
          await this.writeAudit(manager, {
            tenantId,
            action: 'auth.logout',
            targetType: 'session',
            targetId: sessionId,
            requestId,
          });
        }
      });
    }
    return { clearCookies: this.createClearCookies() };
  }

  async createPasswordHash(password: string): Promise<string> {
    return bcrypt.hash(password, BCRYPT_COST);
  }

  async changePassword(
    user: AuthenticatedUser,
    input: ChangePasswordInput,
    requestId: string | null,
  ): Promise<ClearCookieResult> {
    const candidate = await this.users.findOne({
      where: { tenantId: user.tenantId, id: user.id },
    });
    if (
      !candidate ||
      !(await bcrypt.compare(input.currentPassword, candidate.passwordHash))
    ) {
      throw new UnauthorizedException({
        code: 'CURRENT_PASSWORD_INVALID',
        message: 'Kata sandi saat ini tidak valid',
      });
    }
    const passwordHash = await this.createPasswordHash(input.newPassword);
    await this.dataSource.transaction(async (manager) => {
      await manager
        .getRepository(UserEntity)
        .update(
          { tenantId: user.tenantId, id: user.id },
          { passwordHash, mustChangePassword: false },
        );
      await this.revokeUserSessions(
        manager,
        user.tenantId,
        user.id,
        'password_changed',
      );
      await this.writeAudit(manager, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'auth.password_changed',
        targetType: 'user',
        targetId: user.id,
        requestId,
      });
    });
    return { clearCookies: this.createClearCookies() };
  }

  async createPinHash(pin: string): Promise<string> {
    return bcrypt.hash(pin, BCRYPT_COST);
  }

  async revokeAllSessions(
    manager: EntityManager,
    tenantId: string,
    userId: string,
    reason: string,
  ): Promise<void> {
    await this.revokeUserSessions(manager, tenantId, userId, reason);
  }

  async revokeTenantSessions(
    manager: EntityManager,
    tenantId: string,
    reason: string,
  ): Promise<void> {
    await manager
      .getRepository(AuthSessionEntity)
      .createQueryBuilder()
      .update(AuthSessionEntity)
      .set({ revokedAt: new Date(), revokedReason: reason })
      .where('tenant_id = :tenantId AND revoked_at IS NULL', { tenantId })
      .execute();
  }

  async writeAudit(
    manager: EntityManager,
    input: {
      tenantId?: string;
      actorUserId?: string | undefined;
      action: string;
      targetType?: string;
      targetId?: string;
      requestId?: string | null;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    let tenantId = input.tenantId;
    if (!tenantId && input.actorUserId) {
      tenantId = (
        await manager.getRepository(UserEntity).findOne({
          where: { id: input.actorUserId },
          select: { tenantId: true },
        })
      )?.tenantId;
    }
    if (!tenantId) throw new Error('Tenant is required for an audit log');
    const audit = manager.getRepository(AuditLogEntity).create({
      id: randomUUID(),
      tenantId,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      requestId: input.requestId ?? null,
      metadata: input.metadata ?? {},
    });
    await manager.getRepository(AuditLogEntity).save(audit);
  }

  private async signAccessToken(
    user: UserEntity,
    sessionId: string,
  ): Promise<string> {
    return this.jwt.signAsync(
      {
        sub: user.id,
        tid: user.tenantId,
        sid: sessionId,
        role: user.role,
        jti: randomUUID(),
        typ: 'access',
      } satisfies Omit<AccessTokenPayload, 'iat' | 'exp'>,
      { secret: this.accessSecret, expiresIn: this.accessTtlSeconds },
    );
  }

  private async signRefreshToken(
    user: UserEntity,
    sessionId: string,
  ): Promise<string> {
    return this.jwt.signAsync(
      {
        sub: user.id,
        tid: user.tenantId,
        sid: sessionId,
        role: user.role,
        jti: randomUUID(),
        typ: 'refresh',
      } satisfies Omit<RefreshTokenPayload, 'iat' | 'exp'>,
      { secret: this.refreshSecret, expiresIn: this.refreshTtlSeconds },
    );
  }

  private async revokeUserSessions(
    manager: EntityManager,
    tenantId: string,
    userId: string,
    reason: string,
  ): Promise<void> {
    await manager
      .getRepository(AuthSessionEntity)
      .createQueryBuilder()
      .update(AuthSessionEntity)
      .set({ revokedAt: new Date(), revokedReason: reason })
      .where(
        'tenant_id = :tenantId AND user_id = :userId AND revoked_at IS NULL',
        { tenantId, userId },
      )
      .execute();
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private invalidRefreshError(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'INVALID_REFRESH_TOKEN',
      message: 'Sesi tidak valid',
    });
  }

  private toAuthenticatedUser(
    user: UserEntity,
    sessionId: string,
  ): AuthenticatedUser {
    return {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      status: user.status,
      sessionId,
      mustChangePassword: user.mustChangePassword,
    };
  }

  private createAuthCookies(
    accessToken: string,
    refreshToken: string,
  ): CookieDirective[] {
    return [
      {
        name: ACCESS_COOKIE,
        value: accessToken,
        options: {
          httpOnly: true,
          secure: this.cookieSecure,
          sameSite: this.cookieSameSite,
          path: '/api/v1',
          maxAge: this.accessTtlSeconds * 1000,
        },
      },
      {
        name: REFRESH_COOKIE,
        value: refreshToken,
        options: {
          httpOnly: true,
          secure: this.cookieSecure,
          sameSite: this.cookieSameSite,
          path: '/api/v1/auth',
          maxAge: this.refreshTtlSeconds * 1000,
        },
      },
    ];
  }

  private createClearCookies(): ClearCookieDirective[] {
    return [
      {
        name: ACCESS_COOKIE,
        options: {
          httpOnly: true,
          secure: this.cookieSecure,
          sameSite: this.cookieSameSite,
          path: '/api/v1',
        },
      },
      {
        name: REFRESH_COOKIE,
        options: {
          httpOnly: true,
          secure: this.cookieSecure,
          sameSite: this.cookieSameSite,
          path: '/api/v1/auth',
        },
      },
    ];
  }
}
