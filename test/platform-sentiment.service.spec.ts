import { describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import type { SentimentClient } from '../src/integrations/sentiment/sentiment.client.js';
import type { RestaurantConfigEntity } from '../src/restaurant/entities/restaurant-config.entity.js';
import type { ReviewEntity } from '../src/reviews/entities/review.entity.js';
import {
  platformSentimentQuerySchema,
  PlatformSentimentService,
} from '../src/reviews/platform-sentiment.service.js';

describe('PlatformSentimentService', () => {
  it('validates query days bounds with default 30', () => {
    expect(platformSentimentQuerySchema.parse({}).days).toBe(30);
    expect(platformSentimentQuerySchema.parse({ days: '7' }).days).toBe(7);
    expect(() => platformSentimentQuerySchema.parse({ days: 0 })).toThrow();
    expect(() => platformSentimentQuerySchema.parse({ days: 400 })).toThrow();
  });

  it('rejects reload when sentiment service is disabled and succeeds when enabled', async () => {
    const emptyReviews = {} as Repository<ReviewEntity>;
    const emptyTenants = {} as Repository<RestaurantConfigEntity>;

    const disabledClient = {
      isEnabled: vi.fn(() => false),
      reload: vi.fn(),
    } as unknown as SentimentClient;

    const disabledService = new PlatformSentimentService(
      emptyReviews,
      emptyTenants,
      disabledClient,
    );
    await expect(disabledService.reloadModel()).rejects.toMatchObject({
      response: { code: 'SENTIMENT_SERVICE_DISABLED' },
    });

    const reload = vi.fn(async () => ({
      status: 'reloaded' as const,
      modelVersion: 'm6-v1.0.0',
      source: 's3://tumbass/sentiment/models/m6-v1.0.0/model.joblib',
    }));
    const enabledClient = {
      isEnabled: vi.fn(() => true),
      reload,
    } as unknown as SentimentClient;
    const enabledService = new PlatformSentimentService(
      emptyReviews,
      emptyTenants,
      enabledClient,
    );

    const result = await enabledService.reloadModel();
    expect(result).toEqual({
      status: 'reloaded',
      modelVersion: 'm6-v1.0.0',
      source: 's3://tumbass/sentiment/models/m6-v1.0.0/model.joblib',
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('throws TENANT_NOT_FOUND for unknown tenant drill-down', async () => {
    const tenants = {
      findOne: vi.fn(async () => null),
    } as unknown as Repository<RestaurantConfigEntity>;
    const service = new PlatformSentimentService(
      {} as Repository<ReviewEntity>,
      tenants,
      {} as SentimentClient,
    );

    await expect(
      service.tenantDetail('11111111-1111-4111-8111-111111111111', {
        days: 30,
      }),
    ).rejects.toMatchObject({
      response: { code: 'TENANT_NOT_FOUND' },
    });
  });
});
