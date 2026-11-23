import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserEntity } from '../src/auth/entities/user.entity.js';
import { IngredientEntity } from '../src/inventory/entities/ingredient.entity.js';
import { PurchaseEntity } from '../src/inventory/entities/purchase.entity.js';
import { PurchaseItemEntity } from '../src/inventory/entities/purchase-item.entity.js';
import { StockBatchEntity } from '../src/inventory/entities/stock-batch.entity.js';
import { StockOpnameLineEntity } from '../src/inventory/entities/stock-opname-line.entity.js';
import { StockOpnameEntity } from '../src/inventory/entities/stock-opname.entity.js';
import { CashierShiftEntity } from '../src/orders/entities/cashier-shift.entity.js';
import { OrderItemEntity } from '../src/orders/entities/order-item.entity.js';
import { OrderEntity } from '../src/orders/entities/order.entity.js';
import { RestaurantConfigEntity } from '../src/restaurant/entities/restaurant-config.entity.js';
import { ReportingService } from '../src/reporting/reporting.service.js';
import {
  createMigrationTestDataSource,
  reportingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

describe.skipIf(!databaseUrl)('reporting service', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports tenant-local paid activity and current inventory safely', async () => {
    // Stok valid dan "segera kedaluwarsa" dihitung dari hari ini; data uji di bawah
    // memakai tanggal tetap sekitar 17-22 Nov 2026, jadi jam dibekukan di 18 Nov.
    vi.useFakeTimers({
      now: new Date('2026-11-18T05:00:00Z'),
      toFake: ['Date'],
    });
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      reportingMigrations,
      [
        UserEntity,
        RestaurantConfigEntity,
        OrderEntity,
        OrderItemEntity,
        CashierShiftEntity,
        PurchaseEntity,
        PurchaseItemEntity,
        StockOpnameEntity,
        StockOpnameLineEntity,
        IngredientEntity,
        StockBatchEntity,
      ],
    );
    try {
      await dataSource.runMigrations();
      const userId = randomUUID();
      const categoryId = randomUUID();
      const menuId = randomUUID();
      const tableId = randomUUID();
      const ingredientId = randomUUID();
      const purchaseId = randomUUID();
      const purchaseItemId = randomUUID();
      const orderId = randomUUID();
      const incompleteOrderId = randomUUID();
      const opnameId = randomUUID();
      const otherTenantId = randomUUID();
      const otherUserId = randomUUID();
      const otherCategoryId = randomUUID();
      const otherMenuId = randomUUID();
      const otherTableId = randomUUID();

      await dataSource.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password) VALUES ($1, $2, 'owner@report.test', 'Owner Report', 'owner', 'active', 'hash', 'hash', false)`,
        [userId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO categories (id, tenant_id, name, sort_order, is_active) VALUES ($1, $2, 'Report', 0, true)`,
        [categoryId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, price, sort_order, is_active, is_available) VALUES ($1, $2, $3, 'Nasi Uji', 10000, 0, true, true)`,
        [menuId, tenantId, categoryId],
      );
      await dataSource.query(
        `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active) VALUES ($1, $2, 'R-01', 'Report Table', 'report-table-token', 0, true)`,
        [tableId, tenantId],
      );

      await insertPaidOrder(dataSource, {
        id: orderId,
        tenantId,
        tableId,
        userId,
        menuId,
        paidAt: '2026-11-17T16:59:00Z',
        invoice: '20261117-0001',
        method: 'cash',
        status: 'delivered',
        subtotal: 10_000,
        tax: 1_000,
        hpp: 4_000,
        hppComplete: true,
        quantity: 2,
      });
      await insertPaidOrder(dataSource, {
        id: incompleteOrderId,
        tenantId,
        tableId,
        userId,
        menuId,
        paidAt: '2026-11-17T17:00:00Z',
        invoice: '20261118-0001',
        method: 'qris',
        status: 'processing',
        subtotal: 20_000,
        tax: 2_000,
        hpp: 2_000,
        hppComplete: false,
        quantity: 2,
        menuName: 'Nasi Uji Baru',
      });

      await dataSource.query(
        `INSERT INTO cashier_shifts (id, tenant_id, opened_by, closed_by, opened_at, closed_at, opening_cash, counted_cash, cash_sales, qris_sales, transaction_count, expected_cash, variance) VALUES ($1, $2, $3, $3, '2026-11-17T08:00:00Z', '2026-11-17T16:30:00Z', 50000, 61500, 10000, 0, 1, 60000, 1500)`,
        [randomUUID(), tenantId, userId],
      );
      await dataSource.query(
        `INSERT INTO cashier_shifts (id, tenant_id, opened_by, closed_by, opened_at, closed_at, opening_cash, counted_cash, cash_sales, qris_sales, transaction_count, expected_cash, variance) VALUES ($1, $2, $3, $3, '2026-11-17T01:00:00Z', '2026-11-17T07:00:00Z', 50000, 50000, 0, 0, 0, 50000, 0)`,
        [randomUUID(), tenantId, userId],
      );
      await dataSource.query(
        `INSERT INTO ingredients (id, tenant_id, name, base_unit, requires_expiry, low_stock_threshold, is_active) VALUES ($1, $2, 'Susu Uji', 'milliliter', true, 100, true)`,
        [ingredientId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO purchases (id, tenant_id, status, purchased_on, created_by, received_by, received_at, recorded_received_at) VALUES ($1, $2, 'received', '2026-11-17', $3, $3, '2026-11-18T02:00:00Z', '2026-11-18T02:00:00Z')`,
        [purchaseId, tenantId, userId],
      );
      await dataSource.query(
        `INSERT INTO purchase_items (id, tenant_id, purchase_id, ingredient_id, ingredient_name_snapshot, base_unit_snapshot, quantity, total_cost, expires_on) VALUES ($1, $2, $3, $4, 'Susu Uji', 'milliliter', 30, 3000, '2026-11-22')`,
        [purchaseItemId, tenantId, purchaseId, ingredientId],
      );
      await dataSource.query(
        `INSERT INTO stock_batches (id, tenant_id, ingredient_id, purchase_item_id, original_quantity, remaining_quantity, original_cost, remaining_cost, expires_on, received_at) VALUES ($1, $2, $3, $4, 30, 20, 3000, 2000, '2026-11-22', '2026-11-17T02:00:00Z')`,
        [randomUUID(), tenantId, ingredientId, purchaseItemId],
      );
      await dataSource.query(
        `INSERT INTO stock_opnames (id, tenant_id, status, scope, revision, started_by, started_at, posted_by, posted_at) VALUES ($1, $2, 'posted', 'full', 2, $3, '2026-11-17T10:00:00Z', $3, '2026-11-17T11:00:00Z')`,
        [opnameId, tenantId, userId],
      );
      await dataSource.query(
        `INSERT INTO stock_opname_lines (id, tenant_id, stock_opname_id, ingredient_id, ingredient_name_snapshot, base_unit_snapshot, requires_expiry_snapshot, initial_valid_quantity, initial_expired_quantity, counted_against_quantity, counted_quantity, variance, reason, cost_delta, counted_at) VALUES ($1, $2, $3, $4, 'Susu Uji', 'milliliter', true, 30, 0, 30, 20, -10, 'spilled', -1000, '2026-11-17T10:30:00Z')`,
        [randomUUID(), tenantId, opnameId, ingredientId],
      );
      await dataSource.query(
        `INSERT INTO tenants (id, name, slug, hostname, status, city, timezone, qr_base_url, order_expiry_minutes) VALUES ($1, 'Tenant Lain', 'tenant-lain', 'tenant-lain.tumbass.test', 'active', 'Jakarta', 'Asia/Jakarta', 'https://tenant-lain.tumbass.test/menu', 15)`,
        [otherTenantId],
      );
      await dataSource.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password) VALUES ($1, $2, 'owner@other-report.test', 'Owner Lain', 'owner', 'active', 'hash', 'hash', false)`,
        [otherUserId, otherTenantId],
      );
      await dataSource.query(
        `INSERT INTO categories (id, tenant_id, name, sort_order, is_active) VALUES ($1, $2, 'Report', 0, true)`,
        [otherCategoryId, otherTenantId],
      );
      await dataSource.query(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, price, sort_order, is_active, is_available) VALUES ($1, $2, $3, 'Menu Tenant Lain', 99000, 0, true, true)`,
        [otherMenuId, otherTenantId, otherCategoryId],
      );
      await dataSource.query(
        `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active) VALUES ($1, $2, 'R-01', 'Meja Tenant Lain', 'other-report-table-token', 0, true)`,
        [otherTableId, otherTenantId],
      );
      await insertPaidOrder(dataSource, {
        id: randomUUID(),
        tenantId: otherTenantId,
        tableId: otherTableId,
        userId: otherUserId,
        menuId: otherMenuId,
        paidAt: '2026-11-17T10:00:00Z',
        invoice: '20261117-9001',
        method: 'cash',
        status: 'delivered',
        subtotal: 99_000,
        tax: 9_900,
        hpp: 40_000,
        hppComplete: true,
        quantity: 1,
      });

      const service = new ReportingService(dataSource);
      const firstDay = await service.overview(tenantId, {
        from: '2026-11-17',
        to: '2026-11-17',
      });
      expect(firstDay.finance).toMatchObject({
        paidOrderCount: 1,
        salesBeforeTax: 10_000,
        taxCollected: 1_000,
        totalCollected: 11_000,
        hpp: {
          completeOrderCount: 1,
          incompleteOrderCount: 0,
          estimatedGrossProfit: 6_000,
          orderCoverageBps: 10_000,
        },
      });
      expect(firstDay.topItems[0]).toMatchObject({
        menuName: 'Nasi Uji',
        quantity: 2,
      });
      expect(firstDay.purchases).toEqual({
        receivedCount: 1,
        totalCost: 3_000,
      });
      expect(firstDay.stockOpname).toEqual({
        postedCount: 1,
        gainCost: 0,
        lossCost: 1_000,
        netCostDelta: -1_000,
      });
      expect(firstDay.inventory.criticalCount).toBe(1);
      expect(firstDay.inventory.criticalIngredients[0]).toMatchObject({
        validQuantity: 20,
        lowStockThreshold: 100,
      });
      expect(firstDay.inventory.expiringSoon.batches[0]).toMatchObject({
        expiresOn: '2026-11-22',
      });

      const secondDay = await service.overview(tenantId, {
        from: '2026-11-18',
        to: '2026-11-18',
      });
      expect(secondDay.finance.hpp).toMatchObject({
        completeOrderCount: 0,
        incompleteOrderCount: 1,
        coveredSalesBeforeTax: 0,
        estimatedGrossProfit: 0,
        orderCoverageBps: 0,
      });
      expect(secondDay.finance.paymentBreakdown).toContainEqual({
        method: 'qris',
        orderCount: 1,
        amount: 22_000,
      });

      const bothDays = await service.overview(tenantId, {
        from: '2026-11-17',
        to: '2026-11-18',
      });
      expect(bothDays.topItems).toEqual([
        {
          menuItemId: menuId,
          menuName: 'Nasi Uji Baru',
          quantity: 4,
          salesBeforeTax: 30_000,
        },
      ]);

      const shifts = await service.shifts(tenantId, {
        from: '2026-11-17',
        to: '2026-11-17',
        page: 1,
        limit: 1,
      });
      expect(shifts.meta.total).toBe(2);
      expect(shifts.data).toHaveLength(1);
      expect(shifts.data[0]).toMatchObject({
        cashSales: 10_000,
        variance: 1_500,
        closedBy: { displayName: 'Owner Report' },
      });
      const secondPage = await service.shifts(tenantId, {
        from: '2026-11-17',
        to: '2026-11-17',
        page: 2,
        limit: 1,
      });
      expect(secondPage.data).toHaveLength(1);
      expect(secondPage.data[0]).toMatchObject({ cashSales: 0, variance: 0 });
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});

async function insertPaidOrder(
  dataSource: {
    query: (sql: string, parameters?: unknown[]) => Promise<unknown>;
  },
  value: {
    id: string;
    tenantId: string;
    tableId: string;
    userId: string;
    menuId: string;
    paidAt: string;
    invoice: string;
    method: 'cash' | 'qris';
    status: 'processing' | 'delivered';
    subtotal: number;
    tax: number;
    hpp: number;
    hppComplete: boolean;
    quantity: number;
    menuName?: string;
  },
) {
  await dataSource.query(
    `INSERT INTO orders (id, tenant_id, table_id, table_code_snapshot, table_name_snapshot, public_token, customer_phone, source, status, payment_method, payment_status, invoice_date, invoice_number, subtotal, tax_rate_bps, tax_amount, grand_total, actual_hpp, hpp_complete, paid_at, paid_by, expires_at) VALUES ($1, $2, $3, 'R-01', 'Report Table', $4, '+628123456789', 'customer', $5, $6, 'paid', $7, $8, $9, 1000, $10, $11, $12, $13, $14, $15, '2026-11-19T00:00:00Z')`,
    [
      value.id,
      value.tenantId,
      value.tableId,
      `public-${value.id}`,
      value.status,
      value.method,
      value.invoice.slice(0, 8),
      value.invoice,
      value.subtotal,
      value.tax,
      value.subtotal + value.tax,
      value.hpp,
      value.hppComplete,
      value.paidAt,
      value.userId,
    ],
  );
  await dataSource.query(
    `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, menu_name_snapshot, unit_price, option_price_delta, quantity, line_total, sort_order, inventory_tracked, actual_hpp, hpp_complete) VALUES ($1, $2, $3, $4, $10, $5, 0, $6, $7, 0, true, $8, $9)`,
    [
      randomUUID(),
      value.tenantId,
      value.id,
      value.menuId,
      Math.floor(value.subtotal / value.quantity),
      value.quantity,
      value.subtotal,
      value.hpp,
      value.hppComplete,
      value.menuName ?? 'Nasi Uji',
    ],
  );
}
