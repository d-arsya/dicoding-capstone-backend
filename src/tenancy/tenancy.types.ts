import type { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';

export type FrontendSurface = 'public' | 'platform' | 'tenant';

export interface SurfaceContext {
  surface: FrontendSurface;
  hostname: string;
  tenant: RestaurantConfigEntity | null;
}
