import { randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import type { Response } from 'express';
import type { AppEnv } from '../config/env.schema.js';
import type { PlatformLoginInput } from './platform.schemas.js';

export const PLATFORM_SESSION_COOKIE = 'platform_session';

interface PlatformSessionPayload {
  sub: string;
  typ: 'platform';
  jti: string;
  iat?: number;
  exp?: number;
}

@Injectable()
export class PlatformAuthService {
  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly jwt: JwtService,
  ) {}

  async login(
    input: PlatformLoginInput,
  ): Promise<{ email: string; token: string }> {
    const email = this.config.get('PLATFORM_ADMIN_EMAIL').toLowerCase();
    const matches =
      input.email === email &&
      (await bcrypt.compare(
        input.password,
        this.config.get('PLATFORM_ADMIN_PASSWORD_HASH'),
      ));
    if (!matches) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Email atau kata sandi tidak valid',
      });
    }
    const token = await this.jwt.signAsync(
      { sub: email, typ: 'platform', jti: randomUUID() } satisfies Omit<
        PlatformSessionPayload,
        'iat' | 'exp'
      >,
      {
        secret: this.config.get('PLATFORM_SESSION_SECRET'),
        expiresIn: this.config.get('PLATFORM_SESSION_TTL_SECONDS'),
      },
    );
    return { email, token };
  }

  async verify(token: string | undefined): Promise<string> {
    if (!token) this.unauthorized();
    try {
      const payload = await this.jwt.verifyAsync<PlatformSessionPayload>(
        token,
        {
          secret: this.config.get('PLATFORM_SESSION_SECRET'),
        },
      );
      if (
        payload.typ !== 'platform' ||
        payload.sub !== this.config.get('PLATFORM_ADMIN_EMAIL').toLowerCase()
      ) {
        this.unauthorized();
      }
      return payload.sub;
    } catch {
      this.unauthorized();
    }
  }

  setCookie(response: Response, token: string): void {
    response.cookie(PLATFORM_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE'),
      sameSite: this.config.get('COOKIE_SAME_SITE'),
      path: '/api/v1/platform',
      maxAge: this.config.get('PLATFORM_SESSION_TTL_SECONDS') * 1000,
    });
  }

  clearCookie(response: Response): void {
    response.clearCookie(PLATFORM_SESSION_COOKIE, {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE'),
      sameSite: this.config.get('COOKIE_SAME_SITE'),
      path: '/api/v1/platform',
    });
  }

  private unauthorized(): never {
    throw new UnauthorizedException({
      code: 'PLATFORM_SESSION_INVALID',
      message: 'Sesi Platform Admin tidak valid',
    });
  }
}
