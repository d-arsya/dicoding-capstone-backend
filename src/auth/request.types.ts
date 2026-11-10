import type { Request } from 'express';
import type { AccessTokenPayload, AuthenticatedUser } from './auth.types.js';

export interface AuthenticatedRequest extends Request {
  accessTokenPayload?: AccessTokenPayload;
  user?: AuthenticatedUser;
}
