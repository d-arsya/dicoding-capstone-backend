import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../src/auth/auth.types.js';
import type { CatalogService } from '../src/catalog/catalog.service.js';
import {
  mealTimeOf,
  percentiles,
  RecommendationSignalsService,
} from '../src/recommendation/recommendation-signals.service.js';
import { RecommendationSettingsService } from '../src/recommendation/recommendation-settings.service.js';
import { menuRecommendationSchema } from '../src/recommendation/recommendation.schemas.js';
import {
  createMigrationTestDataSource,
  recommendationMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
// Tenant bawaan yang dibuat migrasi SaaS.
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

describe('recommendation helpers', () => {
  it('maps local hours to meal times', () => {
    expect([6, 10, 11, 14, 15, 17, 18, 23].map(mealTimeOf)).toEqual([
      'pagi',
      'pagi',
      'siang',
      'siang',
      'sore',
      'sore',
      'malam',
      'malam',
    ]);
  });

  it('ranks margins as percentiles with ties sharing a rank', () => {
    const ranks = percentiles([
      { id: 'a', value: 1000 },
      { id: 'b', value: 5000 },
      { id: 'c', value: 5000 },
      { id: 'd', value: 9000 },
    ]);
    expect(Object.fromEntries(ranks)).toEqual({
      a: 0,
      b: 0.333,
      c: 0.333,
      d: 1,
    });
    expect(percentiles([{ id: 'x', value: 1 }]).get('x')).toBe(1);
  });

  it('limits companions to five unique menus', () => {
    const ids = Array.from({ length: 6 }, () => randomUUID());
    expect(
      menuRecommendationSchema.safeParse({ featured: true, companionIds: ids })
        .success,
    ).toBe(false);
    const [first] = ids;
    expect(
      menuRecommendationSchema.safeParse({
        featured: false,
        companionIds: [first, first],
      }).success,
    ).toBe(false);
  });
});

describe.skipIf(!databaseUrl)(
  'recommendation settings and signals (Postgres)',
  () => {
    it('stores curation per tenant, audits it, and computes signals', async () => {
      const dataSource = await createMigrationTestDataSource(
        databaseUrl!,
        recommendationMigrations,
      );
      try {
        await dataSource.runMigrations();
        const userId = randomUUID();
        const tableId = randomUUID();
        const categoryId = randomUUID();
        const drinkCategoryId = randomUUID();
        const [main, drink, side, inactive] = [
          randomUUID(),
          randomUUID(),
          randomUUID(),
          randomUUID(),
        ];
        const otherTenantId = randomUUID();
        const otherCategoryId = randomUUID();
        const otherMenu = randomUUID();
        await dataSource.query(
          `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password) VALUES ($1, $2, 'admin@rec.test', 'Admin Rec', 'admin', 'active', 'hash', 'hash', false)`,
          [userId, tenantId],
        );
        await dataSource.query(
          `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active) VALUES ($1, $2, 'R-01', 'Meja 1', 'rec-table-token', 0, true)`,
          [tableId, tenantId],
        );
        await dataSource.query(
          `INSERT INTO categories (id, tenant_id, name, sort_order, is_active) VALUES ($1, $3, 'Gurame', 0, true), ($2, $3, 'Minuman', 1, true)`,
          [categoryId, drinkCategoryId, tenantId],
        );
        await dataSource.query(
          `INSERT INTO menu_items (id, tenant_id, category_id, name, price, sort_order, is_active, is_available) VALUES
           ($1, $5, $6, 'Gurame Bakar', 50000, 0, true, true),
           ($2, $5, $7, 'Es Teh', 5000, 0, true, true),
           ($3, $5, $6, 'Lalapan', 5000, 1, true, true),
           ($4, $5, $6, 'Menu Lama', 5000, 2, false, true)`,
          [main, drink, side, inactive, tenantId, categoryId, drinkCategoryId],
        );
        await dataSource.query(
          `INSERT INTO tenants (id, name, slug, hostname, status, city, timezone, qr_base_url, order_expiry_minutes) VALUES ($1, 'Lain', 'lain', 'lain.tumbass.test', 'active', 'Jakarta', 'Asia/Jakarta', 'https://lain.tumbass.test/menu', 15)`,
          [otherTenantId],
        );
        await dataSource.query(
          `INSERT INTO categories (id, tenant_id, name, sort_order, is_active) VALUES ($1, $2, 'Lain', 0, true)`,
          [otherCategoryId, otherTenantId],
        );
        await dataSource.query(
          `INSERT INTO menu_items (id, tenant_id, category_id, name, price, sort_order, is_active, is_available) VALUES ($1, $2, $3, 'Menu Lain', 9000, 0, true, true)`,
          [otherMenu, otherTenantId, otherCategoryId],
        );

        const writeAudit = vi.fn();
        const settings = new RecommendationSettingsService(dataSource, {
          writeAudit,
        } as never);
        const actor = { id: userId, tenantId } as AuthenticatedUser;

        const initial = await settings.get(tenantId);
        expect(initial.categories.every((row) => row.role === 'utama')).toBe(
          true,
        );
        expect(initial.categories.every((row) => !row.configured)).toBe(true);

        await settings.setCategoryRole(
          actor,
          drinkCategoryId,
          { role: 'minuman' },
          'req-1',
        );
        const saved = await settings.setMenu(
          actor,
          main,
          { featured: true, companionIds: [side, drink] },
          'req-2',
        );
        expect(saved.featuredIds).toEqual([main]);
        expect(saved.menuNames).toEqual({
          [main]: 'Gurame Bakar',
          [side]: 'Lalapan',
          [drink]: 'Es Teh',
        });
        expect(saved.menus).toEqual([
          { menuItemId: main, featured: true, companionIds: [side, drink] },
        ]);
        expect(
          saved.categories.find((row) => row.categoryId === drinkCategoryId),
        ).toMatchObject({ role: 'minuman', configured: true });
        expect(writeAudit).toHaveBeenCalledTimes(2);
        expect(writeAudit.mock.calls[1]?.[1]).toMatchObject({
          tenantId,
          action: 'recommendation.menu.updated',
          targetId: main,
        });

        // Pendamping dari tenant lain, menu nonaktif, atau dirinya sendiri ditolak.
        for (const companionIds of [[otherMenu], [inactive], [main]])
          await expect(
            settings.setMenu(
              actor,
              main,
              { featured: true, companionIds },
              null,
            ),
          ).rejects.toMatchObject({
            response: { code: 'RECOMMENDATION_COMPANIONS_INVALID' },
          });
        await expect(
          settings.setMenu(
            actor,
            otherMenu,
            { featured: true, companionIds: [] },
            null,
          ),
        ).rejects.toMatchObject({ response: { code: 'MENU_ITEM_NOT_FOUND' } });
        await expect(
          settings.setCategoryRole(
            actor,
            otherCategoryId,
            { role: 'sambal' },
            null,
          ),
        ).rejects.toMatchObject({ response: { code: 'CATEGORY_NOT_FOUND' } });
        expect((await settings.get(otherTenantId)).menus).toEqual([]);

        // Pesanan: 300 pesanan siang berisi gurame + es teh, sebagian juga lalapan.
        await dataSource.query(
          `INSERT INTO orders (id, tenant_id, table_id, table_code_snapshot, table_name_snapshot, public_token, customer_phone, source, status, payment_method, payment_status, invoice_date, invoice_number, subtotal, tax_rate_bps, tax_amount, grand_total, actual_hpp, hpp_complete, paid_at, paid_by, expires_at, created_at)
         SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1::uuid, $2::uuid, 'R-01', 'Meja 1', 'rec-' || n, '+628123456789', 'customer', 'paid', 'cash', 'paid',
                '20261201', '20261201-' || lpad(n::text, 4, '0'), 55000, 0, 0, 55000, 30000, true, now(), $3::uuid, now() + interval '1 day',
                date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta' + interval '12 hours' - interval '1 day'
         FROM generate_series(1, 300) AS n`,
          [tenantId, tableId, userId],
        );
        await dataSource.query(
          `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, menu_name_snapshot, unit_price, option_price_delta, quantity, line_total, sort_order, inventory_tracked, actual_hpp, hpp_complete)
         SELECT gen_random_uuid(), $1::uuid, ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, item.id, item.name, item.price, 0, 1, item.price, item.ord, true, item.hpp, true
         FROM generate_series(1, 300) AS n
         CROSS JOIN (VALUES ($2::uuid, 'Gurame Bakar', 50000, 0, 30000), ($3::uuid, 'Es Teh', 5000, 1, 1000)) AS item(id, name, price, ord, hpp)
         UNION ALL
         SELECT gen_random_uuid(), $1::uuid, ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $4::uuid, 'Lalapan', 5000, 0, 1, 5000, 2, true, 4500, true
         FROM generate_series(1, 20) AS n`,
          [tenantId, main, drink, side],
        );

        const getChatbotMenu = vi.fn();
        const catalog = { getChatbotMenu } as unknown as CatalogService;
        getChatbotMenu.mockResolvedValue([
          {
            id: categoryId,
            name: 'Gurame',
            items: [
              {
                id: main,
                name: 'Gurame Bakar',
                description: null,
                price: 50000,
                effectiveAvailable: true,
                optionGroups: [],
              },
              {
                id: side,
                name: 'Lalapan',
                description: null,
                price: 5000,
                effectiveAvailable: false,
                optionGroups: [],
              },
            ],
          },
          {
            id: drinkCategoryId,
            name: 'Minuman',
            items: [
              {
                id: drink,
                name: 'Es Teh',
                description: null,
                price: 5000,
                effectiveAvailable: true,
                optionGroups: [],
              },
            ],
          },
        ]);
        const signals = await new RecommendationSignalsService(
          dataSource,
          catalog,
          settings,
        ).forTenant(tenantId, 'Asia/Jakarta');

        const byId = new Map(signals.catalog.map((row) => [row.id, row]));
        expect(byId.get(main)).toMatchObject({
          role: 'utama',
          featured: true,
          available: true,
          popularity: { pagi: 0, siang: 1, sore: 0, malam: 0 },
        });
        expect(byId.get(drink)).toMatchObject({ role: 'minuman' });
        expect(byId.get(side)?.available).toBe(false);
        // Margin per porsi: gurame 20.000, es teh 4.000, lalapan 500.
        expect(byId.get(main)?.marginPercentile).toBe(1);
        expect(byId.get(side)?.marginPercentile).toBe(0);
        expect(signals.companions).toEqual({ [main]: [side, drink] });
        expect(signals.coPurchase.active).toBe(true);
        expect(signals.coPurchase.multiItemOrders).toBe(300);
        const pair = signals.coPurchase.pairs.find(
          (row) => [row.a, row.b].sort().join() === [main, drink].sort().join(),
        );
        expect(pair?.cooc).toBe(300);
        // Tenant lain tidak melihat data pesanan tenant ini.
        getChatbotMenu.mockResolvedValue([]);
        const other = await new RecommendationSignalsService(
          dataSource,
          catalog,
          settings,
        ).forTenant(otherTenantId, 'Asia/Jakarta');
        expect(other.coPurchase).toEqual({
          active: false,
          multiItemOrders: 0,
          pairs: [],
        });

        await dataSource.undoLastMigration();
        const [{ table }] = (await dataSource.query(
          `SELECT to_regclass('recommendation_companions') AS "table"`,
        )) as [{ table: string | null }];
        expect(table).toBeNull();
      } finally {
        await dataSource.destroy();
      }
    });
  },
);
