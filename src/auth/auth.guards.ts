import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from './request.types.js';
import { AuthService } from './auth.service.js';
import { ALLOW_PASSWORD_CHANGE_KEY, ROLES_KEY } from './auth.decorators.js';
import type {
  AccessTokenPayload,
  AuthenticatedUser,
  UserRole,
} from './auth.types.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.cookies?.access_token;
    if (!token) {
      throw new UnauthorizedException({
        code: 'MISSING_ACCESS_TOKEN',
        message: 'Silakan masuk terlebih dahulu',
      });
    }

    request.accessTokenPayload =
      await this.authService.verifyAccessToken(token);
    const surfaceContext = request.surfaceContext;
    if (
      surfaceContext?.surface !== 'tenant' ||
      !surfaceContext.tenant ||
      surfaceContext.tenant.id !== request.accessTokenPayload.tid
    ) {
      throw new ForbiddenException({
        code: 'TENANT_HOST_MISMATCH',
        message: 'Sesi tidak berlaku untuk hostname tenant ini',
      });
    }
    return true;
  }
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const payload = request.accessTokenPayload as
      AccessTokenPayload | undefined;
    if (!payload) {
      throw new UnauthorizedException({
        code: 'MISSING_ACCESS_TOKEN',
        message: 'Silakan masuk terlebih dahulu',
      });
    }

    request.user = await this.authService.getAuthenticatedUser(payload);
    const allowPasswordChange = this.reflector.getAllAndOverride<boolean>(
      ALLOW_PASSWORD_CHANGE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (request.user.mustChangePassword && !allowPasswordChange) {
      throw new ForbiddenException({
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Ganti kata sandi sementara sebelum melanjutkan',
      });
    }
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user as AuthenticatedUser | undefined;
    if (!user || !roles.includes(user.role)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_ROLE',
        message: 'Peran Anda tidak memiliki akses',
      });
    }
    return true;
  }
}
