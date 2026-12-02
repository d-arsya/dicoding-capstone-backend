import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { validRecommendationIds } from '../src/orders/public-order.service.js';
import { RecommendationEventsService } from '../src/recommendation/recommendation-events.service.js';
import type { RecommendationSignals } from '../src/recommendation/recommendation-signals.service.js';
import { RecommendationService } from '../src/recommendation/recommendation.service.js';
import {
  createMigrationTestDataSource,
  recommendationTrackingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
// Tenant bawaan yang dibuat migrasi SaaS.
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

describe.skipIf(!databaseUrl)('recommendation tracking (Postgres)', () => {
  it('records served lists, validates events, and attributes order lines', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      recommendationTrackingMigrations,
    );
    try {
      await dataSource.runMigrations();
      const [main, drink, other] = [randomUUID(), randomUUID(), randomUUID()];
      const popular = { pagi: 0, siang: 1, sore: 0, malam: 0 };
      const signals: RecommendationSignals = {
        timezone: 'Asia/Jakarta',
        catalog: [main, drink, other].map((id, index) => ({
          id,
          name: `Menu ${index}`,
          categoryId: `c${index}`,
          role: index === 0 ? 'utama' : 'minuman',
          price: 10000,
          available: true,
          featured: false,
          marginPercentile: null,
          popularity: popular,
        })),
        companions: {},
        coPurchase: { active: false, multiItemOrders: 0, pairs: [] },
      };
      const client = {
        recommend: vi.fn().mockResolvedValue({
          version: 'rec-v1',
          items: [
            { menuItemId: drink, source: 'kategori', anchor: null, score: 1 },
          ],
        }),
      };
      const service = new RecommendationService(
        dataSource,
        { forTenant: vi.fn().mockResolvedValue(signals) } as never,
        client as never,
      );
      const tenant = { tenantId, timezone: 'Asia/Jakarta' };

      const served = await service.recommend(tenant, {
        surface: 'keranjang',
        cart: [main],
        sessionKey: 'tab_record_001',
      });
      const [row] = (await dataSource.query(
        `SELECT "surface", "session_key", "holdout", "fallback", "items" FROM "recommendation_requests" WHERE "id" = $1`,
        [served.requestId],
      )) as Array<Record<string, unknown>>;
      expect(row).toMatchObject({
        surface: 'keranjang',
        session_key: 'tab_record_001',
        holdout: false,
        fallback: false,
        items: [{ menuItemId: drink, source: 'kategori', anchor: null }],
      });

      const events = new RecommendationEventsService(dataSource);
      const first = await events.record(tenantId, {
        events: [
          { requestId: served.requestId, menuItemId: drink, type: 'tampil' },
          { requestId: served.requestId, menuItemId: drink, type: 'tambah' },
          // Menu yang tidak ditawarkan dan permintaan tenant lain diabaikan.
          { requestId: served.requestId, menuItemId: other, type: 'klik' },
          { requestId: randomUUID(), menuItemId: drink, type: 'klik' },
        ],
      });
      expect(first).toEqual({ recorded: 2 });
      // Event yang sama dikirim ulang (mis. layar dibuka lagi) tidak dihitung dua kali.
      expect(
        await events.record(tenantId, {
          events: [
            { requestId: served.requestId, menuItemId: drink, type: 'tampil' },
          ],
        }),
      ).toEqual({ recorded: 0 });
      expect(
        await events.record(randomUUID(), {
          events: [
            { requestId: served.requestId, menuItemId: drink, type: 'klik' },
          ],
        }),
      ).toEqual({ recorded: 0 });

      const attributed = await validRecommendationIds(
        dataSource.manager,
        tenantId,
        [
          { menuItemId: drink, recommendationRequestId: served.requestId },
          { menuItemId: other, recommendationRequestId: served.requestId },
          { menuItemId: main },
        ],
      );
      expect(attributed).toEqual([served.requestId, null, null]);
      expect(
        await validRecommendationIds(dataSource.manager, randomUUID(), [
          { menuItemId: drink, recommendationRequestId: served.requestId },
        ]),
      ).toEqual([null]);

      await dataSource.undoLastMigration();
      const columns = (await dataSource.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'order_items' AND column_name = 'recommendation_request_id'`,
      )) as unknown[];
      expect(columns).toEqual([]);
    } finally {
      await dataSource.destroy();
    }
  });
});
