import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';
import {
  ReviewAiStatus,
  ReviewTag,
  type ReviewEntity,
} from '../src/reviews/entities/review.entity.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';

function createService(mocks: {
  order?: { id: string; tenantId: string } | null;
  review?: Partial<ReviewEntity> | null;
}) {
  const ordersRepo = {
    findOne: vi.fn().mockResolvedValue(mocks.order ?? null),
  };
  const reviewsRepo = {
    findOne: vi.fn().mockResolvedValue(mocks.review ?? null),
  };
  const dataSource = {};
  const outbox = {};
  const sentimentClient = {};
  const service = new ReviewsService(
    dataSource as never,
    outbox as never,
    sentimentClient as never,
    reviewsRepo as never,
    ordersRepo as never,
  );
  return { service, ordersRepo, reviewsRepo };
}

describe('ReviewsService.getPublicReview', () => {
  it('returns { review: null } and preserves explicit null through ApiResponseInterceptor when order has no review', async () => {
    const { service } = createService({
      order: { id: 'ord-1', tenantId: 'ten-1' },
      review: null,
    });

    const result = await service.getPublicReview('valid-token-123');
    expect(result).toEqual({ review: null });

    const interceptor = new ApiResponseInterceptor();
    const enveloped = await lastValueFrom(
      interceptor.intercept({} as never, { handle: () => of(result) }),
    );
    expect(enveloped).toEqual({
      success: true,
      data: { review: null },
      meta: null,
      error: null,
    });
  });

  it('returns { review: PublicReviewResponseDto } when a review exists', async () => {
    const createdAt = new Date('2026-12-04T10:00:00.000Z');
    const { service } = createService({
      order: { id: 'ord-2', tenantId: 'ten-1' },
      review: {
        id: 'rev-1',
        orderId: 'ord-2',
        rating: 5,
        tags: [ReviewTag.TASTY],
        comment: 'Mantap!',
        aiStatus: ReviewAiStatus.COMPLETED,
        createdAt,
      },
    });

    const result = await service.getPublicReview('valid-token-456');
    expect(result).toEqual({
      review: {
        id: 'rev-1',
        orderId: 'ord-2',
        rating: 5,
        tags: [ReviewTag.TASTY],
        comment: 'Mantap!',
        createdAt: createdAt.toISOString(),
      },
    });
  });

  it('throws REVIEW_ORDER_NOT_FOUND when order token does not exist', async () => {
    const { service } = createService({ order: null });
    await expect(service.getPublicReview('missing-token')).rejects.toThrow();
  });
});
