import { createParamDecorator, SetMetadata } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest } from './request.types.js';
import { UserRole } from './auth.types.js';

export const ROLES_KEY = 'roles';
export const SKIP_CSRF_KEY = 'skipCsrf';
export const ALLOW_PASSWORD_CHANGE_KEY = 'allowPasswordChange';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);
export const AllowPasswordChange = () =>
  SetMetadata(ALLOW_PASSWORD_CHANGE_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.user;
  },
);
