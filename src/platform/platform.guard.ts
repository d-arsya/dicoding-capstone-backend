import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import type { TenancyRequest } from '../tenancy/tenancy-request.js';
import {
  PLATFORM_SESSION_COOKIE,
  PlatformAuthService,
} from './platform-auth.service.js';

export interface PlatformRequest extends TenancyRequest {
  platformOperatorEmail?: string;
}

@Injectable()
export class PlatformGuard implements CanActivate {
  constructor(private readonly auth: PlatformAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PlatformRequest>();
    if (request.surfaceContext?.surface !== 'platform') {
      throw new ForbiddenException({
        code: 'PLATFORM_HOST_REQUIRED',
        message: 'Endpoint ini hanya tersedia pada hostname Platform Admin',
      });
    }
    this.assertOrigin(request);
    request.platformOperatorEmail = await this.auth.verify(
      request.cookies?.[PLATFORM_SESSION_COOKIE],
    );
    return true;
  }

  private assertOrigin(request: Request): void {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
    const origin = request.get('origin');
    const hostname = (request as PlatformRequest).surfaceContext?.hostname;
    if (!origin || !hostname) this.invalidOrigin();
    let originHostname: string;
    try {
      originHostname = new URL(origin).hostname.toLowerCase();
    } catch {
      this.invalidOrigin();
    }
    if (originHostname !== hostname) this.invalidOrigin();
  }

  private invalidOrigin(): never {
    throw new ForbiddenException({
      code: 'ORIGIN_INVALID',
      message: 'Origin request tidak valid',
    });
  }
}
