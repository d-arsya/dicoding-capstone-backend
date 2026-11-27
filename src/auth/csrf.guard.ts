import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { CsrfService } from './csrf.service.js';
import { SKIP_CSRF_KEY } from './auth.decorators.js';

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly csrf: CsrfService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (
      ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
      req.path?.startsWith('/api/v1/webhooks/')
    ) {
      return true;
    }
    if (
      this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }
    if (!this.csrf.validate(context.switchToHttp().getRequest<Request>())) {
      throw new ForbiddenException({
        code: 'CSRF_INVALID',
        message: 'Token CSRF tidak valid',
      });
    }
    return true;
  }
}
