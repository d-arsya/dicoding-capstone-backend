import type { Request } from 'express';
import type { AccessTokenPayload, AuthenticatedUser } from './auth.types.js';
import type { SurfaceContext } from '../tenancy/tenancy.types.js';

export interface AuthenticatedRequest extends Request {
  accessTokenPayload?: AccessTokenPayload;
  user?: AuthenticatedUser;
  surfaceContext?: SurfaceContext;
}
