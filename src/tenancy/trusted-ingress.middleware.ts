import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  Injectable,
  UnauthorizedException,
  type NestMiddleware,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Response } from 'express';
import type { AppEnv } from '../config/env.schema.js';
import type { TenancyRequest } from './tenancy-request.js';
import { TenancyService } from './tenancy.service.js';

const MAX_CLOCK_SKEW_SECONDS = 60;

@Injectable()
export class TrustedIngressMiddleware implements NestMiddleware {
  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly tenancy: TenancyService,
  ) {}

  async use(
    request: TenancyRequest,
    _response: Response,
    next: NextFunction,
  ): Promise<void> {
    const signedHost = this.singleHeader(request.headers['x-tumbass-host']);
    const timestamp = this.singleHeader(request.headers['x-tumbass-timestamp']);
    const signature = this.singleHeader(request.headers['x-tumbass-signature']);

    if (signedHost || timestamp || signature) {
      if (!signedHost || !timestamp || !signature) this.reject();
      this.verify(request, signedHost, timestamp, signature);
      request.surfaceContext = await this.tenancy.resolveHostname(signedHost);
      next();
      return;
    }

    if (
      this.config.get('NODE_ENV') === 'development' &&
      this.isLoopback(request.ip)
    ) {
      const directHost = this.tenancy.normalizeHostname(request.hostname);
      const hostname = directHost.endsWith('.tumbass.localhost')
        ? directHost
        : this.config.get('LOCAL_DEV_TENANT_HOSTNAME');
      request.surfaceContext = await this.tenancy.resolveHostname(hostname);
      next();
      return;
    }
    if (this.isUnsignedAllowedPath(request.originalUrl)) {
      next();
      return;
    }
    this.reject();
  }

  private verify(
    request: TenancyRequest,
    hostname: string,
    timestamp: string,
    signature: string,
  ): void {
    const seconds = Number(timestamp);
    if (
      !Number.isInteger(seconds) ||
      Math.abs(Math.floor(Date.now() / 1000) - seconds) > MAX_CLOCK_SKEW_SECONDS
    ) {
      this.reject();
    }
    const path = request.originalUrl.split('?')[0] ?? request.path;
    const payload = `${timestamp}\n${request.method.toUpperCase()}\n${path}\n${this.tenancy.normalizeHostname(hostname)}`;
    const expected = createHmac(
      'sha256',
      this.config.get('INGRESS_SHARED_SECRET'),
    )
      .update(payload)
      .digest();
    let received: Buffer;
    try {
      received = Buffer.from(signature, 'hex');
    } catch {
      this.reject();
    }
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      this.reject();
    }
  }

  private singleHeader(
    value: string | string[] | undefined,
  ): string | undefined {
    return Array.isArray(value) ? undefined : value;
  }

  private isLoopback(ip: string | undefined): boolean {
    return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  }

  private isUnsignedAllowedPath(url: string): boolean {
    const path = url.split('?')[0] ?? url;
    return (
      path === '/api/v1/health' ||
      path === '/api/v1/health/ping' ||
      path === '/openapi.json' ||
      path.startsWith('/api/v1/webhooks/') ||
      // Dipanggil server-to-server; dijaga ChatbotServiceGuard, bukan tanda tangan ingress.
      path.startsWith('/api/v1/internal/chatbot/') ||
      path.startsWith('/openapi/') ||
      path.startsWith('/docs')
    );
  }

  private reject(): never {
    throw new UnauthorizedException({
      code: 'UNTRUSTED_INGRESS',
      message: 'Konteks hostname tidak dapat diverifikasi',
    });
  }
}
