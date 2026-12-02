import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  meanDifference,
  RecommendationReportService,
} from '../src/recommendation/recommendation-report.service.js';
import {
  createMigrationTestDataSource,
  recommendationTrackingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
// Tenant bawaan yang dibuat migrasi SaaS.
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

describe('meanDifference', () => {
  it('returns the difference with a 95% confidence interval', () => {
    const result = meanDifference(
      { mean: 3, std: 1, n: 100 },
      { mean: 2.5, std: 1, n: 100 },
    );
    expect(result.value).toBe(0.5);
    expect(result.ciLow).toBeCloseTo(0.22, 2);
    expect(result.ciHigh).toBeCloseTo(0.78, 2);
  });
});

describe.skipIf(!databaseUrl)('recommendation report (Postgres)', () => {
  it('reports the funnel, attribution, and holdout comparison', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      recommendationTrackingMigrations,
    );
    try {
      await dataSource.runMigrations();
      const tableId = randomUUID();
      const categoryId = randomUUID();
      const [main, drink] = [randomUUID(), randomUUID()];
      await dataSource.query(
        `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active) VALUES ($1, $2, 'R-01', 'Meja 1', 'report-table-token', 0, true)`,
        [tableId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO categories (id, tenant_id, name, sort_order, is_active) VALUES ($1, $2, 'Menu', 0, true)`,
        [categoryId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, price, sort_order, is_active, is_available) VALUES ($1, $3, $4, 'Gurame', 50000, 0, true, true), ($2, $3, $4, 'Es Teh', 5000, 1, true, true)`,
        [main, drink, tenantId, categoryId],
      );
      // Sesi rekomendasi s1-s100 dan sesi pembanding h1-h100, masing-masing satu daftar.
      const requestId = randomUUID();
      await dataSource.query(
        `INSERT INTO recommendation_requests (id, tenant_id, surface, session_key, holdout, fallback, meal_time, items)
         VALUES ($1, $2, 'keranjang', 'sesi_rek_1', false, false, 'siang', $3::jsonb)`,
        [
          requestId,
          tenantId,
          JSON.stringify([
            { menuItemId: drink, source: 'kurasi', anchor: main },
          ]),
        ],
      );
      await dataSource.query(
        `INSERT INTO recommendation_requests (id, tenant_id, surface, session_key, holdout, fallback, meal_time, items)
         SELECT gen_random_uuid(), $1::uuid, 'menu', 'sesi_rek_' || n, false, n % 10 = 0, 'siang', '[]'::jsonb FROM generate_series(2, 100) n
         UNION ALL
         SELECT gen_random_uuid(), $1::uuid, 'keranjang', 'sesi_pemb_' || n, true, false, 'siang', '[]'::jsonb FROM generate_series(1, 100) n`,
        [tenantId],
      );
      await dataSource.query(
        `INSERT INTO recommendation_events (tenant_id, request_id, menu_item_id, type) VALUES ($1, $2, $3, 'tampil'), ($1, $2, $3, 'klik'), ($1, $2, $3, 'tambah')`,
        [tenantId, requestId, drink],
      );
      // Sesi rekomendasi: 2 item per pesanan; pembanding: 1 item. Satu baris dari rekomendasi.
      await dataSource.query(
        `INSERT INTO orders (id, tenant_id, table_id, table_code_snapshot, table_name_snapshot, public_token, customer_phone, source, status, payment_method, payment_status, invoice_date, invoice_number, subtotal, tax_rate_bps, tax_amount, grand_total, expires_at, recommendation_session)
         SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1::uuid, $2::uuid, 'R-01', 'Meja 1', 'rep-' || n, '+628123456789', 'customer', 'paid', 'cash', 'paid',
                '20261202', '20261202-' || lpad(n::text, 4, '0'),
                CASE WHEN n <= 100 THEN 55000 ELSE 50000 END, 0, 0, CASE WHEN n <= 100 THEN 55000 ELSE 50000 END,
                now() + interval '1 day',
                CASE WHEN n <= 100 THEN 'sesi_rek_' || n ELSE 'sesi_pemb_' || (n - 100) END
         FROM generate_series(1, 200) n`,
        [tenantId, tableId],
      );
      await dataSource.query(
        `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, menu_name_snapshot, unit_price, option_price_delta, quantity, line_total, sort_order, inventory_tracked, recommendation_request_id)
         SELECT gen_random_uuid(), $1::uuid, ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $2::uuid, 'Gurame', 50000, 0, 1, 50000, 0, false, null FROM generate_series(1, 200) n
         UNION ALL
         SELECT gen_random_uuid(), $1::uuid, ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $3::uuid, 'Es Teh', 5000, 0, 1, 5000, 1, false,
                CASE WHEN n = 1 THEN $4::uuid END FROM generate_series(1, 100) n`,
        [tenantId, main, drink, requestId],
      );

      const report = await new RecommendationReportService(dataSource).report(
        [tenantId],
        new Date(Date.now() - 86_400_000),
        new Date(Date.now() + 86_400_000),
      );
      expect(report).toMatchObject({
        served: 100,
        holdoutServed: 100,
        fallbackBps: 1000,
        attributed: { lines: 1, revenue: 5000 },
      });
      expect(report?.funnel).toEqual([
        {
          surface: 'keranjang',
          source: 'kurasi',
          tampil: 1,
          klik: 1,
          tambah: 1,
          addRateBps: 10_000,
        },
      ]);
      const comparison = report!.comparison;
      expect(comparison.enough).toBe(true);
      expect(comparison.recommended).toEqual({
        orders: 100,
        itemsPerOrder: 2,
        orderValue: 55000,
      });
      expect(comparison.holdout).toEqual({
        orders: 100,
        itemsPerOrder: 1,
        orderValue: 50000,
      });
      expect(comparison.itemsPerOrderDiff).toEqual({
        value: 1,
        ciLow: 1,
        ciHigh: 1,
      });

      // 100 pesanan berisi 2 menu: belum mencapai ambang 300 pembelian bersama.
      const otherTenant = randomUUID();
      expect(
        await new RecommendationReportService(dataSource).coPurchaseStatus([
          tenantId,
          otherTenant,
        ]),
      ).toEqual([
        { tenantId, multiItemOrders: 100, threshold: 300, active: false },
        {
          tenantId: otherTenant,
          multiItemOrders: 0,
          threshold: 300,
          active: false,
        },
      ]);

      // Tenant lain tidak melihat apa pun dari tenant ini.
      const other = await new RecommendationReportService(dataSource).report(
        [randomUUID()],
        new Date(Date.now() - 86_400_000),
        new Date(Date.now() + 86_400_000),
      );
      expect(other).toMatchObject({
        served: 0,
        funnel: [],
        attributed: { lines: 0 },
      });
      expect(other?.comparison.enough).toBe(false);
      expect(other?.comparison.itemsPerOrderDiff).toBeNull();
    } finally {
      await dataSource.destroy();
    }
  });
});
