import { describe, expect, it, vi } from 'vitest';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import type { IntegrationOutboxEntity } from '../src/integrations/integration-outbox.entity.js';
import type { OutboxService } from '../src/integrations/outbox.service.js';
import type { SentimentClient } from '../src/integrations/sentiment/sentiment.client.js';
import {
  OrderPaymentStatus,
  type OrderEntity,
} from '../src/orders/entities/order.entity.js';
import {
  ReviewAiStatus,
  ReviewEntity,
  ReviewSentimentLabel,
  ReviewTag,
} from '../src/reviews/entities/review.entity.js';
import {
  ReviewSentimentWorker,
  SENTIMENT_OUTBOX_CHANNEL,
  SENTIMENT_REQUESTED_EVENT,
} from '../src/reviews/review-sentiment.worker.js';
import {
  createReviewSchema,
  manualLabelReviewSchema,
} from '../src/reviews/review.schemas.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORDER_A = '33333333-3333-4333-8333-333333333333';
const REVIEW_A = '44444444-4444-4444-8444-444444444444';

function makeOrder(overrides: Partial<OrderEntity> = {}): OrderEntity {
  return {
    id: ORDER_A,
    tenantId: TENANT_A,
    publicToken: 'order-token-high-entropy-000001',
    invoiceNumber: '20261124-0001',
    tableCodeSnapshot: 'T-06',
    paymentStatus: OrderPaymentStatus.PAID,
    ...overrides,
  } as OrderEntity;
}

function makeReview(overrides: Partial<ReviewEntity> = {}): ReviewEntity {
  const now = new Date('2026-11-24T05:00:00.000Z');
  return {
    id: REVIEW_A,
    tenantId: TENANT_A,
    orderId: ORDER_A,
    rating: 5,
    tags: [ReviewTag.TASTY],
    comment: 'Ayam bakarnya enak banget!',
    aiSentiment: ReviewSentimentLabel.POSITIVE,
    aiProbPositive: 0.96,
    aiConfidence: 0.96,
    aiNeedsReview: false,
    aiModelVersion: 'm6-v1.0.0',
    aiStatus: ReviewAiStatus.COMPLETED,
    aiScoredAt: now,
    aiError: null,
    manualSentiment: null,
    manualLabeledBy: null,
    manualLabeledAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as ReviewEntity;
}

describe('review schemas', () => {
  it('validates rating bounds, deduplicates tags, and trims empty comment to null', () => {
    const parsed = createReviewSchema.parse({
      rating: 5,
      tags: [ReviewTag.TASTY, ReviewTag.TASTY],
      comment: '   ',
    });
    expect(parsed).toEqual({
      rating: 5,
      tags: [ReviewTag.TASTY],
      comment: null,
    });
    expect(() => createReviewSchema.parse({ rating: 0 })).toThrow();
    expect(() => createReviewSchema.parse({ rating: 6 })).toThrow();
    expect(
      manualLabelReviewSchema.parse({ sentiment: ReviewSentimentLabel.NEUTRAL })
        .sentiment,
    ).toBe('neutral');
    expect(manualLabelReviewSchema.parse({ sentiment: null }).sentiment).toBe(
      null,
    );
  });
});

describe('ReviewsService', () => {
  function setup(options: { sentimentEnabled?: boolean } = {}) {
    const storedReviews = new Map<string, ReviewEntity>();
    const storedOrders = new Map<string, OrderEntity>();
    const enqueued: unknown[] = [];

    const reviewRepo = {
      findOne: vi.fn(
        async ({
          where,
        }: {
          where: { tenantId: string; id?: string; orderId?: string };
        }) => {
          for (const review of storedReviews.values()) {
            if (review.tenantId !== where.tenantId) continue;
            if (where.id && review.id !== where.id) continue;
            if (where.orderId && review.orderId !== where.orderId) continue;
            return review;
          }
          return null;
        },
      ),
      create: vi.fn((data: Partial<ReviewEntity>) => {
        const now = new Date('2026-11-24T05:00:00.000Z');
        return {
          createdAt: now,
          updatedAt: now,
          ...data,
        } as ReviewEntity;
      }),
      save: vi.fn(async (entity: ReviewEntity) => {
        storedReviews.set(entity.id, entity);
        return entity;
      }),
      update: vi.fn(
        async (
          criteria: { tenantId: string; id: string },
          patch: Partial<ReviewEntity>,
        ) => {
          const existing = storedReviews.get(criteria.id);
          if (existing && existing.tenantId === criteria.tenantId) {
            Object.assign(existing, patch);
          }
        },
      ),
    } as unknown as Repository<ReviewEntity>;

    const orderRepo = {
      findOne: vi.fn(
        async ({ where }: { where: { publicToken: string } }) =>
          storedOrders.get(where.publicToken) ?? null,
      ),
      find: vi.fn(async () => Array.from(storedOrders.values())),
    } as unknown as Repository<OrderEntity>;

    const manager = {
      getRepository: vi.fn(() => reviewRepo),
    } as unknown as EntityManager;

    const dataSource = {
      transaction: vi.fn(async (cb: (m: EntityManager) => Promise<unknown>) =>
        cb(manager),
      ),
    } as unknown as DataSource;

    const outbox = {
      registerHandler: vi.fn(),
      enqueueEvent: vi.fn(async (_m: EntityManager, event: unknown) => {
        enqueued.push(event);
      }),
    } as unknown as OutboxService;

    const sentimentClient = {
      isEnabled: vi.fn(() => options.sentimentEnabled ?? true),
      predict: vi.fn(),
    } as unknown as SentimentClient;

    const service = new ReviewsService(
      dataSource,
      outbox,
      sentimentClient,
      reviewRepo,
      orderRepo,
    );

    return {
      service,
      storedReviews,
      storedOrders,
      enqueued,
      reviewRepo,
      outbox,
      sentimentClient,
    };
  }

  it('enqueues sentiment outbox event for paid order with comment', async () => {
    const { service, storedOrders, storedReviews, enqueued } = setup({
      sentimentEnabled: true,
    });
    const order = makeOrder();
    storedOrders.set(order.publicToken, order);

    const created = await service.createPublicReview(order.publicToken, {
      rating: 5,
      tags: [ReviewTag.TASTY, ReviewTag.FRIENDLY_STAFF],
      comment: 'Enak banget dan cepat!',
    });

    expect(created.orderId).toBe(ORDER_A);
    expect(created.rating).toBe(5);
    expect(created.tags).toEqual([ReviewTag.TASTY, ReviewTag.FRIENDLY_STAFF]);
    const saved = storedReviews.get(created.id);
    expect(saved?.aiStatus).toBe(ReviewAiStatus.PENDING);
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0]).toMatchObject({
      tenantId: TENANT_A,
      destinationChannel: SENTIMENT_OUTBOX_CHANNEL,
      eventType: SENTIMENT_REQUESTED_EVENT,
      aggregateId: created.id,
    });
  });

  it('skips AI outbox when comment is empty or sentiment service disabled', async () => {
    const { service, storedOrders, storedReviews, enqueued } = setup({
      sentimentEnabled: false,
    });
    const order = makeOrder();
    storedOrders.set(order.publicToken, order);

    const created = await service.createPublicReview(order.publicToken, {
      rating: 4,
      tags: [],
      comment: 'Lumayan enak',
    });

    expect(storedReviews.get(created.id)?.aiStatus).toBe(
      ReviewAiStatus.SKIPPED,
    );
    expect(enqueued).toHaveLength(0);
  });

  it('rejects unpaid orders and duplicate reviews', async () => {
    const { service, storedOrders } = setup();
    const unpaid = makeOrder({
      publicToken: 'unpaid-token-000000000000001',
      paymentStatus: OrderPaymentStatus.PENDING_PAYMENT,
    });
    storedOrders.set(unpaid.publicToken, unpaid);

    await expect(
      service.createPublicReview(unpaid.publicToken, {
        rating: 5,
        tags: [],
        comment: 'Bagus',
      }),
    ).rejects.toMatchObject({ response: { code: 'ORDER_NOT_PAID' } });

    const paid = makeOrder();
    storedOrders.set(paid.publicToken, paid);
    await service.createPublicReview(paid.publicToken, {
      rating: 5,
      tags: [],
      comment: 'Mantap',
    });
    await expect(
      service.createPublicReview(paid.publicToken, {
        rating: 4,
        tags: [],
        comment: 'Ulasan kedua',
      }),
    ).rejects.toMatchObject({ response: { code: 'REVIEW_ALREADY_EXISTS' } });
  });

  it('enforces tenant isolation on manual relabel and retrySentiment', async () => {
    const { service, storedReviews } = setup({ sentimentEnabled: true });
    storedReviews.set(REVIEW_A, makeReview());

    // Negative cross-tenant test: Tenant B cannot mutate Tenant A's review.
    await expect(
      service.setManualSentiment(TENANT_B, ADMIN_B, REVIEW_A, {
        sentiment: ReviewSentimentLabel.NEGATIVE,
      }),
    ).rejects.toMatchObject({ response: { code: 'REVIEW_NOT_FOUND' } });

    await expect(
      service.retrySentiment(TENANT_B, REVIEW_A),
    ).rejects.toMatchObject({ response: { code: 'REVIEW_NOT_FOUND' } });

    // Tenant A Admin succeeds and manual sentiment overrides effectiveSentiment.
    const relabeled = await service.setManualSentiment(
      TENANT_A,
      ADMIN_A,
      REVIEW_A,
      { sentiment: ReviewSentimentLabel.NEUTRAL },
    );
    expect(relabeled.manualSentiment).toBe(ReviewSentimentLabel.NEUTRAL);
    expect(relabeled.effectiveSentiment).toBe(ReviewSentimentLabel.NEUTRAL);
    expect(relabeled.aiSentiment).toBe(ReviewSentimentLabel.POSITIVE);
  });
});

describe('ReviewSentimentWorker', () => {
  it('updates only ai_* columns and preserves manual_sentiment', async () => {
    const review = makeReview({
      aiSentiment: null,
      aiStatus: ReviewAiStatus.PENDING,
      manualSentiment: ReviewSentimentLabel.NEGATIVE,
      manualLabeledBy: ADMIN_A,
    });

    const update = vi.fn();
    const reviewRepo = {
      findOne: vi.fn(async () => review),
      update,
    } as unknown as Repository<ReviewEntity>;

    const registerHandler = vi.fn();
    const outbox = {
      registerHandler,
    } as unknown as OutboxService;

    const sentimentClient = {
      predict: vi.fn(async () => ({
        label: 'positive' as const,
        probPositive: 0.91,
        confidence: 0.91,
        needsReview: false,
        modelVersion: 'm6-v1.0.0',
      })),
    } as unknown as SentimentClient;

    const worker = new ReviewSentimentWorker(
      outbox,
      sentimentClient,
      reviewRepo,
    );
    worker.onModuleInit();
    expect(registerHandler).toHaveBeenCalledWith(
      SENTIMENT_OUTBOX_CHANNEL,
      worker,
    );

    const outboxRow = {
      tenantId: TENANT_A,
      aggregateId: REVIEW_A,
      destinationChannel: SENTIMENT_OUTBOX_CHANNEL,
    } as IntegrationOutboxEntity;

    await worker.handle(outboxRow);

    expect(update).toHaveBeenCalledWith(
      { tenantId: TENANT_A, id: REVIEW_A },
      expect.objectContaining({
        aiSentiment: ReviewSentimentLabel.POSITIVE,
        aiProbPositive: 0.91,
        aiConfidence: 0.91,
        aiNeedsReview: false,
        aiModelVersion: 'm6-v1.0.0',
        aiStatus: ReviewAiStatus.COMPLETED,
        aiError: null,
      }),
    );
    const patchArg = update.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(patchArg).not.toHaveProperty('manualSentiment');
    expect(patchArg).not.toHaveProperty('manualLabeledBy');

    await worker.onDeadLetter(outboxRow, 'SENTIMENT_MODEL_UNAVAILABLE');
    expect(update).toHaveBeenLastCalledWith(
      { tenantId: TENANT_A, id: REVIEW_A },
      {
        aiStatus: ReviewAiStatus.FAILED,
        aiError: 'SENTIMENT_MODEL_UNAVAILABLE',
      },
    );
  });
});
