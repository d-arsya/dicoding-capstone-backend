import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { IntegrationOutboxEntity } from '../src/integrations/integration-outbox.entity.js';
import { OutboxService } from '../src/integrations/outbox.service.js';
import { OrderEntity } from '../src/orders/entities/order.entity.js';
import {
  ReviewAiStatus,
  ReviewEntity,
  ReviewSentimentLabel,
} from '../src/reviews/entities/review.entity.js';
import {
  ReviewSentimentWorker,
  SENTIMENT_OUTBOX_CHANNEL,
  SENTIMENT_REQUESTED_EVENT,
} from '../src/reviews/review-sentiment.worker.js';
import { listReviewsSchema } from '../src/reviews/review.schemas.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';
import {
  createMigrationTestDataSource,
  recommendationTrackingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const adminId = 'cd1f5d21-6d61-4b7c-9c3e-4f4a2a5db009';

describe.skipIf(!databaseUrl)(
  'review AI worker and filtering flow (Postgres)',
  () => {
    let db: DataSource;
    let reviews: ReviewsService;
    let worker: ReviewSentimentWorker;
    const predict = vi.fn();

    beforeAll(async () => {
      db = await createMigrationTestDataSource(
        databaseUrl!,
        recommendationTrackingMigrations,
        [OrderEntity, ReviewEntity, IntegrationOutboxEntity],
      );
      await db.runMigrations();
      await db.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password)
       VALUES ($1, $2, 'admin@reviews-flow.test', 'Reviews Admin', 'admin', 'active', 'hash', 'hash', false)`,
        [adminId, tenantId],
      );
      const tableId = randomUUID();
      await db.query(
        `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active)
       VALUES ($1, $2, 'R-01', 'Review Table', 'review-flow-table-token-0000000000000000001', 0, true)`,
        [tableId, tenantId],
      );

      const outbox = new OutboxService(db, {
        publishOrderEvent: vi.fn(),
      } as never);
      const sentimentClient = { isEnabled: () => true, predict };
      reviews = new ReviewsService(
        db,
        outbox,
        sentimentClient as never,
        db.getRepository(ReviewEntity),
        db.getRepository(OrderEntity),
      );
      worker = new ReviewSentimentWorker(
        outbox,
        sentimentClient as never,
        db.getRepository(ReviewEntity),
      );

      for (const [index, status] of [
        ['pending_score', 'Nunggu lama banget, makanan dingin'],
        ['blank_comment', null],
      ] as const) {
        const orderId = randomUUID();
        await db.query(
          `INSERT INTO orders (id, tenant_id, table_id, table_code_snapshot, table_name_snapshot, public_token, customer_phone, source, status, payment_method, payment_status, invoice_date, invoice_number, subtotal, tax_rate_bps, tax_amount, grand_total, actual_hpp, hpp_complete, paid_at, expires_at)
         VALUES ($1, $2, $3, 'R-01', 'Review Table', $4, '+6281234567890', 'customer', 'paid', 'cash', 'paid', CURRENT_DATE, $5, 10000, 1000, 1000, 11000, 0, true, now(), now() + interval '1 day')`,
          [
            orderId,
            tenantId,
            tableId,
            `review-flow-order-${index}-${randomUUID()}`,
            `20261217-700${index === 'pending_score' ? 1 : 2}`,
          ],
        );
        await reviews.createPublicReview(
          (await db.getRepository(OrderEntity).findOneByOrFail({ id: orderId }))
            .publicToken,
          status
            ? { rating: 2, tags: [], comment: status }
            : { rating: 5, tags: [] },
        );
      }
    }, 60_000);

    afterAll(async () => {
      await db?.destroy();
    });

    it('scores comments via outbox worker, preserves manual overrides, filters lists, and handles dead-letter failures', async () => {
      const all = await reviews.list(tenantId, listReviewsSchema.parse({}));
      expect(all.meta.total).toBe(2);
      const commented = all.data.find((item) => item.comment !== null)!;
      const blank = all.data.find((item) => item.comment === null)!;
      expect(commented.aiStatus).toBe(ReviewAiStatus.PENDING);
      expect(blank.aiStatus).toBe(ReviewAiStatus.SKIPPED);
      const outboxRepo = db.getRepository(IntegrationOutboxEntity);
      const queuedRows = await outboxRepo.findBy({ tenantId });
      expect(queuedRows).toHaveLength(1);
      expect(queuedRows[0]).toMatchObject({
        destinationChannel: SENTIMENT_OUTBOX_CHANNEL,
        eventType: SENTIMENT_REQUESTED_EVENT,
        aggregateType: 'review',
        aggregateId: commented.id,
      });

      predict.mockResolvedValueOnce({
        label: 'negative',
        probPositive: 0.08,
        confidence: 0.92,
        needsReview: true,
        modelVersion: 'm6-v2.0.0',
      });
      await worker.handle({
        tenantId,
        aggregateId: commented.id,
      } as IntegrationOutboxEntity);

      const neg = await reviews.list(
        tenantId,
        listReviewsSchema.parse({ sentiment: 'negative', needsReview: 'true' }),
      );
      expect(neg.data).toHaveLength(1);
      expect(neg.data[0]).toMatchObject({
        id: commented.id,
        aiSentiment: ReviewSentimentLabel.NEGATIVE,
        aiStatus: ReviewAiStatus.COMPLETED,
        aiModelVersion: 'm6-v2.0.0',
        aiNeedsReview: true,
      });

      await reviews.setManualSentiment(tenantId, adminId, commented.id, {
        sentiment: ReviewSentimentLabel.NEUTRAL,
      });

      // Worker re-scoring must preserve manualSentiment.
      predict.mockResolvedValueOnce({
        label: 'negative',
        probPositive: 0.1,
        confidence: 0.9,
        needsReview: false,
        modelVersion: 'm6-v2.0.1',
      });
      await worker.handle({
        tenantId,
        aggregateId: commented.id,
      } as IntegrationOutboxEntity);

      const neutral = await reviews.list(
        tenantId,
        listReviewsSchema.parse({ sentiment: 'neutral' }),
      );
      expect(neutral.data).toHaveLength(1);
      expect(neutral.data[0]).toMatchObject({
        id: commented.id,
        manualSentiment: ReviewSentimentLabel.NEUTRAL,
        effectiveSentiment: ReviewSentimentLabel.NEUTRAL,
        aiModelVersion: 'm6-v2.0.1',
      });
      expect(
        (
          await reviews.list(
            tenantId,
            listReviewsSchema.parse({ sentiment: 'negative' }),
          )
        ).data,
      ).toHaveLength(0);

      const summary = await reviews.summary(tenantId);
      expect(summary).toMatchObject({
        totalReviews: 2,
        neutralCount: 1,
        unscoredCount: 1,
        manualLabeledCount: 1,
      });

      await worker.onDeadLetter(
        { tenantId, aggregateId: commented.id } as IntegrationOutboxEntity,
        'SENTIMENT_MODEL_UNAVAILABLE',
      );
      const failed = await reviews.list(
        tenantId,
        listReviewsSchema.parse({ aiStatus: 'failed' }),
      );
      expect(failed.data).toHaveLength(1);

      const retried = await reviews.retrySentiment(tenantId, commented.id);
      expect(retried.aiStatus).toBe(ReviewAiStatus.PENDING);
      expect(
        await outboxRepo.findBy({ tenantId, aggregateId: commented.id }),
      ).toHaveLength(2);
    }, 30_000);
  },
);
