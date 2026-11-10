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
import { authError } from './auth-error.js';
import {
  type AccessTokenPayload,
  type AuthenticatedUser,
  type RefreshTokenPayload,
  UserStatus,
} from './auth.types.js';
import { AuthSessionEntity } from './entities/auth-session.entity.js';
import { AuditLogEntity } from './entities/audit-log.entity.js';
import { UserEntity } from './entities/user.entity.js';
import type { LoginInput } from './auth.schemas.js';

export interface TokenBundle {
  accessToken: string;
  refreshToken: string;
  user: AuthenticatedUser;
  expiresAt: Date;
}

const BCRYPT_COST = 12;

@Injectable()
export class AuthService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlSeconds: number;

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(AuthSessionEntity)
    private readonly sessions: Repository<AuthSessionEntity>,
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.accessSecret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
    this.refreshSecret = config.getOrThrow<string>('JWT_REFRESH_SECRET');
    this.accessTtlSeconds = config.getOrThrow<number>('JWT_ACCESS_TTL_SECONDS');
    this.refreshTtlSeconds = config.getOrThrow<number>(
      'JWT_REFRESH_TTL_SECONDS',
    );
  }

  async login(
    input: LoginInput,
    requestId: string | null,
  ): Promise<TokenBundle> {
    const candidate = await this.users.findOne({
      where: { email: input.email },
    });

    if (!candidate || candidate.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials',
      });
    }

    const passwordMatches = await bcrypt.compare(
      input.password,
      candidate.passwordHash,
    );
    if (!passwordMatches) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials',
      });
    }

    const sessionId = randomUUID();
    const refreshToken = await this.signRefreshToken(candidate, sessionId);
    const accessToken = await this.signAccessToken(candidate, sessionId);
    const expiresAt = new Date(Date.now() + this.refreshTtlSeconds * 1000);

    await this.dataSource.transaction(async (manager) => {
      const lockedUser = await manager.getRepository(UserEntity).findOne({
        where: { id: candidate.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedUser || lockedUser.status !== UserStatus.ACTIVE) {
        throw new UnauthorizedException({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials',
        });
      }

      await this.revokeUserSessions(manager, candidate.id, 'login_replaced');
      const session = manager.getRepository(AuthSessionEntity).create({
        id: sessionId,
        userId: candidate.id,
        refreshTokenHash: this.hashToken(refreshToken),
        expiresAt,
        revokedAt: null,
        revokedReason: null,
        lastUsedAt: null,
      });
      await manager.getRepository(AuthSessionEntity).save(session);
      await this.writeAudit(manager, {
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
    };
  }

  async refresh(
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

    if (payload.typ !== 'refresh') {
      throw this.invalidRefreshError();
    }

    return this.dataSource.transaction(async (manager) => {
      const session = await manager.getRepository(AuthSessionEntity).findOne({
        where: { id: payload.sid },
        lock: { mode: 'pessimistic_write' },
      });
      const user = await manager.getRepository(UserEntity).findOne({
        where: { id: payload.sub },
        lock: { mode: 'pessimistic_read' },
      });

      if (!session || !user || session.userId !== user.id) {
        throw this.invalidRefreshError();
      }

      if (session.revokedAt) {
        throw authError(401, 'SESSION_REVOKED', 'Session is no longer active');
      }

      if (session.refreshTokenHash !== this.hashToken(refreshToken)) {
        session.revokedAt = new Date();
        session.revokedReason = 'refresh_token_reuse';
        await manager.getRepository(AuthSessionEntity).save(session);
        await this.writeAudit(manager, {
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
      };
    });
  }

  async getAuthenticatedUser(
    payload: AccessTokenPayload,
  ): Promise<AuthenticatedUser> {
    if (payload.typ !== 'access') {
      throw new UnauthorizedException({
        code: 'INVALID_ACCESS_TOKEN',
        message: 'Invalid access token',
      });
    }

    const session = await this.sessions.findOne({
      where: { id: payload.sid, userId: payload.sub, revokedAt: IsNull() },
    });
    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (
      !session ||
      !user ||
      user.status !== UserStatus.ACTIVE ||
      session.expiresAt.getTime() <= Date.now()
    ) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Session is no longer active',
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
        message: 'Invalid access token',
      });
    }
  }

  async logout(
    sessionId: string | undefined,
    requestId: string | null,
  ): Promise<void> {
    if (!sessionId) return;
    await this.dataSource.transaction(async (manager) => {
      const result = await manager
        .getRepository(AuthSessionEntity)
        .update(
          { id: sessionId, revokedAt: IsNull() },
          { revokedAt: new Date(), revokedReason: 'logout' },
        );
      if (result.affected) {
        await this.writeAudit(manager, {
          action: 'auth.logout',
          targetType: 'session',
          targetId: sessionId,
          requestId,
        });
      }
    });
  }

  async createPasswordHash(password: string): Promise<string> {
    return bcrypt.hash(password, BCRYPT_COST);
  }

  async createPinHash(pin: string): Promise<string> {
    return bcrypt.hash(pin, BCRYPT_COST);
  }

  async revokeAllSessions(
    manager: EntityManager,
    userId: string,
    reason: string,
  ): Promise<void> {
    await this.revokeUserSessions(manager, userId, reason);
  }

  async writeAudit(
    manager: EntityManager,
    input: {
      actorUserId?: string;
      action: string;
      targetType?: string;
      targetId?: string;
      requestId?: string | null;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    const audit = manager.getRepository(AuditLogEntity).create({
      id: randomUUID(),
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
    userId: string,
    reason: string,
  ): Promise<void> {
    await manager
      .getRepository(AuthSessionEntity)
      .createQueryBuilder()
      .update(AuthSessionEntity)
      .set({ revokedAt: new Date(), revokedReason: reason })
      .where('user_id = :userId AND revoked_at IS NULL', { userId })
      .execute();
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private invalidRefreshError(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'INVALID_REFRESH_TOKEN',
      message: 'Invalid refresh token',
    });
  }

  private toAuthenticatedUser(
    user: UserEntity,
    sessionId: string,
  ): AuthenticatedUser {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      status: user.status,
      sessionId,
    };
  }
}
