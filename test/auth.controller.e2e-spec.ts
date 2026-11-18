import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthController } from '../src/auth/auth.controller.js';
import { AuthService } from '../src/auth/auth.service.js';
import { CsrfService } from '../src/auth/csrf.service.js';
import { UserRole, UserStatus } from '../src/auth/auth.types.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';

describe('AuthController (HTTP)', () => {
  let application: INestApplication;
  const authService = {
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
  };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authService },
        {
          provide: ConfigService,
          useValue: new ConfigService({
            COOKIE_SECURE: false,
            COOKIE_SAME_SITE: 'lax',
            JWT_ACCESS_TTL_SECONDS: 1800,
            JWT_REFRESH_TTL_SECONDS: 604800,
            CSRF_SECRET: 'csrf-secret-012345678901234567890123',
          }),
        },
        CsrfService,
      ],
    }).compile();
    application = module.createNestApplication();
    application.use(cookieParser());
    application.use(
      (
        request: { surfaceContext?: unknown },
        _response: unknown,
        next: () => void,
      ) => {
        request.surfaceContext = {
          surface: 'tenant',
          hostname: 'banyubening.tumbass.localhost',
          tenant: {
            id: '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001',
          },
        };
        next();
      },
    );
    application.useGlobalInterceptors(new ApiResponseInterceptor());
    await application.init();
  });

  afterEach(async () => {
    await application.close();
    vi.clearAllMocks();
  });

  it('generates csrf token and uses unprefixed auth cookies', async () => {
    const user = {
      id: '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1001',
      tenantId: '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001',
      email: 'owner@banyubening.com',
      displayName: 'Owner',
      role: UserRole.OWNER,
      status: UserStatus.ACTIVE,
      sessionId: 'session-id',
      mustChangePassword: false,
    };
    authService.login.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      user,
      expiresAt: new Date('2026-11-17T00:00:00.000Z'),
      cookies: [
        {
          name: 'access_token',
          value: 'access-token',
          options: {
            httpOnly: true,
            secure: false,
            sameSite: 'lax',
            path: '/api/v1',
            maxAge: 1800000,
          },
        },
        {
          name: 'refresh_token',
          value: 'refresh-token',
          options: {
            httpOnly: true,
            secure: false,
            sameSite: 'lax',
            path: '/api/v1/auth',
            maxAge: 604800000,
          },
        },
      ],
    });

    const csrfResponse = await request(application.getHttpServer()).get(
      '/auth/csrf',
    );
    expect(csrfResponse.status).toBe(200);
    expect(csrfResponse.body.data.csrfToken).toEqual(expect.any(String));

    const loginResponse = await request(application.getHttpServer())
      .post('/auth/login')
      .send({ email: user.email, password: 'password' });
    expect(loginResponse.status).toBe(201);
    expect(loginResponse.body.data.user.email).toBe(user.email);
    const setCookieHeader = [loginResponse.headers['set-cookie']]
      .flat()
      .join(';');
    expect(setCookieHeader).toContain('access_token=');
    expect(setCookieHeader).toContain('refresh_token=');
  });
});
