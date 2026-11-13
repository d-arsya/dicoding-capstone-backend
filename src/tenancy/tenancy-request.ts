import type { Request } from 'express';
import type { SurfaceContext } from './tenancy.types.js';

export interface TenancyRequest extends Request {
  surfaceContext?: SurfaceContext;
}
