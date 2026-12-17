import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RestaurantConfigEntity } from '../src/restaurant/entities/restaurant-config.entity.js';
import {
  ReviewAiStatus,
  ReviewEntity,
  ReviewSentimentLabel,
} from '../src/reviews/entities/review.entity.js';
import { PlatformSentimentService } from '../src/reviews/platform-sentiment.service.js';
import {
  createMigrationTestDataSource,
  recommendationTrackingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const tenantA = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const tenantB = '5d1f5d21-6d61-4b7c-9c3e-4f4a2a5db099';

describe.skipIf(!databaseUrl)(
  'platform sentiment aggregation flow (Postgres)',
  () => {
    let db: DataSource;
    let service: PlatformSentimentService;
    const piiComment = 'Pelanggan Budi +6281299988877 sangat kecewa';

    beforeAll(async () => {
      db = await createMigrationTestDataSource(
        databaseUrl!,
        recommendationTrackingMigrations,
        [RestaurantConfigEntity, ReviewEntity],
      );
      await db.runMigrations();
      await db.query(
        `INSERT INTO tenants (id, name, slug, hostname, status, city, timezone, qr_base_url, order_expiry_minutes)
         VALUES ($1, 'Second Sentiment Tenant', 'second-sentiment', 'second-sentiment.test', 'active', 'Jakarta', 'Asia/Jakarta', 'https://second-sentiment.test/menu', 15)`,
        [tenantB],
      );
      const tableA = randomUUID();
      const tableB = randomUUID();
      await db.query(
        `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active)
         VALUES ($1, $2, 'S-01', 'Sentiment Table A', 'sentiment-table-token-a-0000000000000000001', 0, true),
                ($3, $4, 'S-01', 'Sentiment Table B', 'sentiment-table-token-b-0000000000000000001', 0, true)`,
        [tableA, tenantA, tableB, tenantB],
      );

      const rows = [
        {
          tenant: tenantA,
          table: tableA,
          daysAgo: 2,
          rating: 5,
          comment: piiComment,
          aiStatus: ReviewAiStatus.COMPLETED,
          aiSentiment: ReviewSentimentLabel.NEGATIVE,
          manualSentiment: ReviewSentimentLabel.POSITIVE,
          aiNeedsReview: false,
          modelVersion: 'm6-v2.0.0',
        },
        {
          tenant: tenantA,
          table: tableA,
          daysAgo: 15,
          rating: 3,
          comment: 'Biasa saja',
          aiStatus: ReviewAiStatus.COMPLETED,
          aiSentiment: ReviewSentimentLabel.NEUTRAL,
          manualSentiment: null,
          aiNeedsReview: true,
          modelVersion: 'm6-v2.0.0',
        },
        {
          tenant: tenantA,
          table: tableA,
          daysAgo: 45,
          rating: 1,
          comment: 'Lama sekali',
          aiStatus: ReviewAiStatus.FAILED,
          aiSentiment: null,
          manualSentiment: null,
          aiNeedsReview: false,
          modelVersion: null,
        },
        {
          tenant: tenantB,
          table: tableB,
          daysAgo: 120,
          rating: 4,
          comment: 'Komentar lama tenant B',
          aiStatus: ReviewAiStatus.COMPLETED,
          aiSentiment: ReviewSentimentLabel.POSITIVE,
          manualSentiment: null,
          aiNeedsReview: false,
          modelVersion: 'm6-v1.0.0',
        },
      ];

      for (const [index, row] of rows.entries()) {
        const orderId = randomUUID();
        const createdAt = new Date(Date.now() - row.daysAgo * 86_400_000);
        await db.query(
          `INSERT INTO orders (id, tenant_id, table_id, table_code_snapshot, table_name_snapshot, public_token, customer_name, customer_phone, source, status, payment_method, payment_status, invoice_date, invoice_number, subtotal, tax_rate_bps, tax_amount, grand_total, actual_hpp, hpp_complete, paid_at, expires_at)
           VALUES ($1, $2, $3, 'S-01', 'Sentiment Table', $4, 'Rahasia Nama', '+6281299988877', 'customer', 'paid', 'cash', 'paid', CURRENT_DATE, $5, 10000, 1000, 1000, 11000, 0, true, now(), now() + interval '1 day')`,
          [
            orderId,
            row.tenant,
            row.table,
            `sentiment-order-token-${index}-${randomUUID()}`,
            `20261217-800${index}`,
          ],
        );
        await db.query(
          `INSERT INTO reviews (id, tenant_id, order_id, rating, tags, comment, ai_sentiment, ai_confidence, ai_needs_review, ai_model_version, ai_status, manual_sentiment, created_at, updated_at)
           VALUES ($1, $2, $3, $4, '[]'::jsonb, $5, $6, 0.88, $7, $8, $9, $10, $11, $11)`,
          [
            randomUUID(),
            row.tenant,
            orderId,
            row.rating,
            row.comment,
            row.aiSentiment,
            row.aiNeedsReview,
            row.modelVersion,
            row.aiStatus,
            row.manualSentiment,
            createdAt,
          ],
        );
      }

      service = new PlatformSentimentService(
        db.getRepository(ReviewEntity),
        db.getRepository(RestaurantConfigEntity),
        {
          checkHealth: vi.fn().mockResolvedValue({
            configured: true,
            ready: true,
            modelVersion: 'm6-v2.0.0',
          }),
        } as never,
      );
    }, 60_000);

    afterAll(async () => {
      await db?.destroy();
    });

    it('aggregates cross-tenant overview and tenant drill-down across periods without exposing PII', async () => {
      const sevenDays = await service.overview({ days: 7 });
      expect(sevenDays.totals).toMatchObject({
        totalReviews: 1,
        positiveCount: 1,
        neutralCount: 0,
        negativeCount: 0,
        manualLabeledCount: 1,
        overrideCount: 1,
        overrideRate: 100,
      });

      const thirtyDays = await service.overview({ days: 30 });
      expect(thirtyDays.totals).toMatchObject({
        totalReviews: 2,
        positiveCount: 1,
        neutralCount: 1,
        needsReviewCount: 1,
        manualLabeledCount: 1,
        overrideCount: 1,
      });

      const ninetyDays = await service.overview({ days: 90 });
      expect(ninetyDays.totals).toMatchObject({
        totalReviews: 3,
        failedCount: 1,
        unscoredCount: 1,
      });

      const oneYear = await service.overview({ days: 365 });
      expect(oneYear.totals.totalReviews).toBe(4);
      expect(oneYear.byModelVersion).toHaveLength(2);
      expect(oneYear.tenants).toHaveLength(2);

      const detail = await service.tenantDetail(tenantA, { days: 90 });
      expect(detail.totals.totalReviews).toBe(3);
      expect(detail.ratingDistribution).toEqual([
        { rating: 5, count: 1 },
        { rating: 4, count: 0 },
        { rating: 3, count: 1 },
        { rating: 2, count: 0 },
        { rating: 1, count: 1 },
      ]);

      const serialized = JSON.stringify({ oneYear, detail });
      expect(serialized).not.toContain(piiComment);
      expect(serialized).not.toContain('Rahasia Nama');
      expect(serialized).not.toContain('+6281299988877');
      expect(serialized).not.toContain('Biasa saja');
      expect(serialized).not.toContain('Komentar lama');
    }, 30_000);
  },
);
