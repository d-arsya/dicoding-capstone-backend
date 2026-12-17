import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthController } from '../src/auth/auth.controller.js';
import { AuthService } from '../src/auth/auth.service.js';
import {
  AuthGuard,
  RolesGuard,
  SessionGuard,
} from '../src/auth/auth.guards.js';
import { UserRole, UserStatus } from '../src/auth/auth.types.js';
import { CsrfGuard } from '../src/auth/csrf.guard.js';
import { CsrfService } from '../src/auth/csrf.service.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';
import { CashierOrderService } from '../src/orders/cashier-order.service.js';
import { CashierShiftController } from '../src/orders/cashier-shift.controller.js';
import { CashierShiftService } from '../src/orders/cashier-shift.service.js';
import { CashierOrderController } from '../src/orders/orders.controller.js';
import { StaffRealtimeController } from '../src/orders/payment.controller.js';
import { PaymentService } from '../src/orders/payment.service.js';

const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

describe('staff HTTP security boundaries', () => {
  let application: INestApplication;
  const authService = {
    verifyAccessToken: vi.fn(async (token: string) => ({
      sub: `${token}-user`,
      tid: tenantId,
      sid: `${token}-session`,
      role: token.replace('-token', '') as UserRole,
      jti: `${token}-jti`,
      typ: 'access' as const,
    })),
    getAuthenticatedUser: vi.fn(async (payload: { role: UserRole }) => ({
      id: '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1001',
      tenantId,
      email: `${payload.role}@example.test`,
      displayName: payload.role,
      role: payload.role,
      status: UserStatus.ACTIVE,
      sessionId: 'session-id',
      mustChangePassword: false,
    })),
    logout: vi.fn().mockResolvedValue({ clearCookies: [] }),
  };
  const shifts = {
    current: vi.fn().mockResolvedValue({ shift: null }),
    open: vi.fn(),
  };
  const realtime = {
    staffRealtime: vi.fn().mockResolvedValue({ token: 'test' }),
  };
  const orders = { listForCashier: vi.fn() };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        AuthController,
        CashierOrderController,
        CashierShiftController,
        StaffRealtimeController,
      ],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: CashierOrderService, useValue: orders },
        { provide: CashierShiftService, useValue: shifts },
        { provide: PaymentService, useValue: realtime },
        {
          provide: ConfigService,
          useValue: new ConfigService({
            COOKIE_SECURE: false,
            COOKIE_SAME_SITE: 'lax',
            CSRF_SECRET: 'test-csrf-secret-012345678901234567890123',
          }),
        },
        CsrfService,
        AuthGuard,
        SessionGuard,
        RolesGuard,
      ],
    }).compile();
    application = module.createNestApplication();
    application.setGlobalPrefix('api/v1');
    application.use(cookieParser());
    application.use(
      (req: { surfaceContext?: unknown }, _res: unknown, next: () => void) => {
        req.surfaceContext = {
          surface: 'tenant',
          hostname: 'banyubening.tumbass.localhost',
          tenant: { id: tenantId },
        };
        next();
      },
    );
    application.useGlobalGuards(
      new CsrfGuard(module.get(CsrfService), module.get(Reflector)),
    );
    application.useGlobalInterceptors(new ApiResponseInterceptor());
    application.useGlobalFilters(new ApiExceptionFilter());
    await application.init();
  });

  afterEach(async () => {
    await application.close();
    vi.clearAllMocks();
  });

  it.each([
    '/api/v1/auth/me',
    '/api/v1/orders',
    '/api/v1/shifts/current',
    '/api/v1/realtime/credentials',
  ])('rejects an unauthenticated GET %s with 401', async (path) => {
    const response = await request(application.getHttpServer()).get(path);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('MISSING_ACCESS_TOKEN');
  });

  it.each([UserRole.OWNER, UserRole.ADMIN])(
    'forbids %s from cashier shift and realtime endpoints',
    async (role) => {
      for (const path of [
        '/api/v1/shifts/current',
        '/api/v1/realtime/credentials',
      ]) {
        const response = await request(application.getHttpServer())
          .get(path)
          .set('Cookie', `access_token=${role}-token`);
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
      }
      expect(shifts.current).not.toHaveBeenCalled();
      expect(realtime.staffRealtime).not.toHaveBeenCalled();
    },
  );

  it('allows a cashier to read the current shift', async () => {
    const response = await request(application.getHttpServer())
      .get('/api/v1/shifts/current')
      .set('Cookie', 'access_token=cashier-token');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ shift: null });
    expect(shifts.current).toHaveBeenCalledOnce();
  });

  it.each([UserRole.OWNER, UserRole.ADMIN])(
    'forbids %s from opening a cashier shift even with valid CSRF',
    async (role) => {
      const server = application.getHttpServer();
      const csrf = await request(server).get('/api/v1/auth/csrf');
      const csrfCookie = [csrf.headers['set-cookie']]
        .flat()
        .find((cookie) => cookie?.startsWith('csrf_token='));
      expect(csrfCookie).toBeDefined();

      const response = await request(server)
        .post('/api/v1/shifts')
        .set('Cookie', [`access_token=${role}-token`, csrfCookie!])
        .set('X-CSRF-Token', csrf.body.data.csrfToken)
        .send({ openingCash: 0 });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
      expect(shifts.open).not.toHaveBeenCalled();
    },
  );

  it('rejects authenticated logout without CSRF and accepts a valid token', async () => {
    const server = application.getHttpServer();
    const missing = await request(server)
      .post('/api/v1/auth/logout')
      .set('Cookie', 'access_token=cashier-token');
    expect(missing.status).toBe(403);
    expect(missing.body.error.code).toBe('CSRF_INVALID');
    expect(authService.logout).not.toHaveBeenCalled();

    const csrf = await request(server).get('/api/v1/auth/csrf');
    expect(csrf.status).toBe(200);
    const csrfCookie = [csrf.headers['set-cookie']]
      .flat()
      .find((cookie) => cookie?.startsWith('csrf_token='));
    expect(csrfCookie).toBeDefined();

    const allowed = await request(server)
      .post('/api/v1/auth/logout')
      .set('Cookie', ['access_token=cashier-token', csrfCookie!])
      .set('X-CSRF-Token', csrf.body.data.csrfToken);
    expect(allowed.status).toBe(201);
    expect(allowed.body.data.revoked).toBe(true);
    expect(authService.logout).toHaveBeenCalledOnce();
  });
});
