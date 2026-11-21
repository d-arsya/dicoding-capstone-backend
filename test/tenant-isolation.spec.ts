import { createHmac } from 'node:crypto';
import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthGuard } from '../src/auth/auth.guards.js';
import { UserRole } from '../src/auth/auth.types.js';
import { StaffService } from '../src/staff/staff.service.js';
import { TrustedIngressMiddleware } from '../src/tenancy/trusted-ingress.middleware.js';

const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('tenant isolation boundaries', () => {
  const ingressSecret = 'test-ingress-secret-with-at-least-32-characters';

  function ingress(nodeEnv: 'development' | 'production') {
    const resolveHostname = vi.fn().mockResolvedValue({
      surface: 'tenant',
      hostname: 'tenant-a.tumbass.my.id',
      tenant: { id: TENANT_A },
    });
    const middleware = new TrustedIngressMiddleware(
      {
        get: (key: string) =>
          ({
            NODE_ENV: nodeEnv,
            INGRESS_SHARED_SECRET: ingressSecret,
            LOCAL_DEV_TENANT_HOSTNAME: 'banyubening.tumbass.localhost',
          })[key],
      } as never,
      {
        normalizeHostname: (value: string) =>
          value.trim().toLowerCase().split(':')[0],
        resolveHostname,
      } as never,
    );
    return { middleware, resolveHostname };
  }

  it('accepts a fresh ingress signature and resolves its signed hostname', async () => {
    const { middleware, resolveHostname } = ingress('production');
    const timestamp = String(Math.floor(Date.now() / 1000));
    const path = '/api/v1/public/host-context';
    const hostname = 'tenant-a.tumbass.my.id';
    const signature = createHmac('sha256', ingressSecret)
      .update(`${timestamp}\nGET\n${path}\n${hostname}`)
      .digest('hex');
    const request = {
      headers: {
        'x-tumbass-host': hostname,
        'x-tumbass-timestamp': timestamp,
        'x-tumbass-signature': signature,
      },
      originalUrl: path,
      path,
      method: 'GET',
      ip: '203.0.113.10',
    };
    const next = vi.fn();

    await middleware.use(request as never, {} as never, next);

    expect(resolveHostname).toHaveBeenCalledWith(hostname);
    expect(next).toHaveBeenCalledOnce();
    expect(request).toHaveProperty('surfaceContext.tenant.id', TENANT_A);
  });

  it('rejects unsigned business requests and expired signatures in production', async () => {
    const { middleware } = ingress('production');
    await expect(
      middleware.use(
        {
          headers: {},
          originalUrl: '/api/v1/orders',
          method: 'GET',
          ip: '127.0.0.1',
        } as never,
        {} as never,
        vi.fn(),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      middleware.use(
        {
          headers: {
            'x-tumbass-host': 'tenant-a.tumbass.my.id',
            'x-tumbass-timestamp': '1',
            'x-tumbass-signature': '00'.repeat(32),
          },
          originalUrl: '/api/v1/orders',
          method: 'GET',
          ip: '203.0.113.10',
        } as never,
        {} as never,
        vi.fn(),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('lets only the internal chatbot path through without an ingress signature', async () => {
    const { middleware, resolveHostname } = ingress('production');
    const next = vi.fn();

    await middleware.use(
      {
        headers: {},
        originalUrl: '/api/v1/internal/chatbot/context',
        method: 'GET',
        ip: '203.0.113.20',
      } as never,
      {} as never,
      next,
    );
    expect(next).toHaveBeenCalledOnce();
    expect(resolveHostname).not.toHaveBeenCalled();

    for (const originalUrl of [
      '/api/v1/internal/other',
      '/api/v1/internal/chatbot',
      '/api/v1/public/chat/context',
    ]) {
      await expect(
        middleware.use(
          {
            headers: {},
            originalUrl,
            method: 'GET',
            ip: '203.0.113.20',
          } as never,
          {} as never,
          vi.fn(),
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }
  });

  it('rejects a valid staff token on another tenant hostname', async () => {
    const guard = new AuthGuard({
      verifyAccessToken: vi.fn().mockResolvedValue({
        sub: 'user-a',
        sid: 'session-a',
        tid: TENANT_A,
        role: UserRole.OWNER,
        typ: 'access',
        jti: 'token-a',
      }),
    } as never);
    const request = {
      cookies: { access_token: 'valid-token' },
      surfaceContext: {
        surface: 'tenant',
        hostname: 'tenant-b.tumbass.my.id',
        tenant: { id: TENANT_B },
      },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('scopes staff listings to the authenticated tenant', async () => {
    const findAndCount = vi.fn().mockResolvedValue([[], 0]);
    const service = new StaffService(
      {
        getRepository: () => ({ findAndCount }),
      } as never,
      {} as never,
    );

    await service.list(
      {
        id: 'owner-a',
        tenantId: TENANT_A,
        email: 'owner-a@example.test',
        displayName: 'Owner A',
        role: UserRole.OWNER,
        status: 'active',
        sessionId: 'session-a',
        mustChangePassword: false,
      } as never,
      { page: 1, limit: 20 },
    );

    expect(findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: TENANT_A }),
      }),
    );
  });
});
