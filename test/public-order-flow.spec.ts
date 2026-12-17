import { randomUUID } from 'node:crypto';
import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { UserEntity } from '../src/auth/entities/user.entity.js';
import {
  UserRole,
  UserStatus,
  type AuthenticatedUser,
} from '../src/auth/auth.types.js';
import { CategoryEntity } from '../src/catalog/entities/category.entity.js';
import { MenuItemEntity } from '../src/catalog/entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from '../src/catalog/entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from '../src/catalog/entities/menu-option-group.entity.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';
import { IngredientEntity } from '../src/inventory/entities/ingredient.entity.js';
import { InventoryShortageEntity } from '../src/inventory/entities/inventory-shortage.entity.js';
import { MenuRecipeComponentEntity } from '../src/inventory/entities/menu-recipe-component.entity.js';
import { MenuRecipeEntity } from '../src/inventory/entities/menu-recipe.entity.js';
import { MenuRecipeOptionAdjustmentEntity } from '../src/inventory/entities/menu-recipe-option-adjustment.entity.js';
import { OrderItemIngredientSnapshotEntity } from '../src/inventory/entities/order-item-ingredient-snapshot.entity.js';
import { PurchaseItemEntity } from '../src/inventory/entities/purchase-item.entity.js';
import { PurchaseEntity } from '../src/inventory/entities/purchase.entity.js';
import { StockBatchEntity } from '../src/inventory/entities/stock-batch.entity.js';
import { StockConsumptionEntity } from '../src/inventory/entities/stock-consumption.entity.js';
import { StockLedgerEntryEntity } from '../src/inventory/entities/stock-ledger-entry.entity.js';
import { StockOpnameLineEntity } from '../src/inventory/entities/stock-opname-line.entity.js';
import { StockOpnameEntity } from '../src/inventory/entities/stock-opname.entity.js';
import { InventoryService } from '../src/inventory/inventory.service.js';
import { CashierShiftService } from '../src/orders/cashier-shift.service.js';
import { CashierOrderService } from '../src/orders/cashier-order.service.js';
import { CashierShiftEntity } from '../src/orders/entities/cashier-shift.entity.js';
import { IdempotencyRecordEntity } from '../src/orders/entities/idempotency-record.entity.js';
import { InvoiceCounterEntity } from '../src/orders/entities/invoice-counter.entity.js';
import { OrderItemOptionEntity } from '../src/orders/entities/order-item-option.entity.js';
import { OrderItemEntity } from '../src/orders/entities/order-item.entity.js';
import { OrderStatusHistoryEntity } from '../src/orders/entities/order-status-history.entity.js';
import { OrderEntity } from '../src/orders/entities/order.entity.js';
import { PaymentProofAttemptEntity } from '../src/orders/entities/payment-proof-attempt.entity.js';
import { PaymentStatusHistoryEntity } from '../src/orders/entities/payment-status-history.entity.js';
import { PaymentEntity } from '../src/orders/entities/payment.entity.js';
import {
  PublicOrderController,
  PublicOrderTrackingController,
} from '../src/orders/orders.controller.js';
import { createOrderSchema } from '../src/orders/order.schemas.js';
import { OrdersService } from '../src/orders/orders.service.js';
import { PaymentService } from '../src/orders/payment.service.js';
import { PublicOrderService } from '../src/orders/public-order.service.js';
import { RestaurantConfigEntity } from '../src/restaurant/entities/restaurant-config.entity.js';
import { TaxRateEntity } from '../src/restaurant/entities/tax-rate.entity.js';
import { ReportingService } from '../src/reporting/reporting.service.js';
import {
  ReviewEntity,
  ReviewSentimentLabel,
} from '../src/reviews/entities/review.entity.js';
import { PublicReviewsController } from '../src/reviews/reviews.controller.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';
import { RestaurantTableEntity } from '../src/tables/entities/restaurant-table.entity.js';
import {
  createMigrationTestDataSource,
  recommendationTrackingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const otherTenantId = '5d1f5d21-6d61-4b7c-9c3e-4f4a2a5db002';
const cashierId = '6d1f5d21-6d61-4b7c-9c3e-4f4a2a5db003';
const ownerId = 'ad1f5d21-6d61-4b7c-9c3e-4f4a2a5db007';
const menuId = '7d1f5d21-6d61-4b7c-9c3e-4f4a2a5db004';
const otherMenuId = '8d1f5d21-6d61-4b7c-9c3e-4f4a2a5db005';
const fefoMenuId = '9d1f5d21-6d61-4b7c-9c3e-4f4a2a5db006';
const tableTokens = [
  'public-order-test-table-token-0000000000000001',
  'public-order-test-table-token-0000000000000002',
  'public-order-test-table-token-0000000000000003',
  'public-order-test-other-tenant-token-00000000001',
  'public-order-test-fefo-table-token-00000000001',
];
const cashier: AuthenticatedUser = {
  id: cashierId,
  tenantId,
  email: 'cashier@public-order.test',
  displayName: 'Test Cashier',
  role: UserRole.CASHIER,
  status: UserStatus.ACTIVE,
  sessionId: randomUUID(),
  mustChangePassword: false,
};

function orderInput(
  selectedMenuId = menuId,
  paymentMethod: 'cash' | 'qris' = 'cash',
) {
  return createOrderSchema.parse({
    customerName: 'Test Guest',
    customerPhone: '081234567890',
    paymentMethod,
    items: [{ menuItemId: selectedMenuId, quantity: 1 }],
  });
}

describe.skipIf(!databaseUrl)(
  'public order and cashier transaction flow (Postgres)',
  () => {
    let db: DataSource;
    let app: INestApplication;
    let publicOrders: PublicOrderService;
    let shifts: CashierShiftService;
    let payments: PaymentService;
    let cashierOrders: CashierOrderService;
    let reports: ReportingService;
    let reviews: ReviewsService;
    const getQrisInstruction = vi.fn().mockResolvedValue(null);

    beforeAll(async () => {
      db = await createMigrationTestDataSource(
        databaseUrl!,
        recommendationTrackingMigrations,
        [
          UserEntity,
          CategoryEntity,
          MenuItemEntity,
          MenuOptionChoiceEntity,
          MenuOptionGroupEntity,
          RestaurantConfigEntity,
          TaxRateEntity,
          RestaurantTableEntity,
          InvoiceCounterEntity,
          OrderEntity,
          OrderItemEntity,
          OrderItemOptionEntity,
          OrderStatusHistoryEntity,
          IdempotencyRecordEntity,
          PaymentEntity,
          PaymentStatusHistoryEntity,
          PaymentProofAttemptEntity,
          CashierShiftEntity,
          IngredientEntity,
          PurchaseEntity,
          PurchaseItemEntity,
          StockOpnameEntity,
          StockOpnameLineEntity,
          OrderItemIngredientSnapshotEntity,
          StockBatchEntity,
          StockConsumptionEntity,
          StockLedgerEntryEntity,
          InventoryShortageEntity,
          ReviewEntity,
          MenuRecipeEntity,
          MenuRecipeComponentEntity,
          MenuRecipeOptionAdjustmentEntity,
        ],
      );
      await db.runMigrations();
      await db.query(
        "UPDATE tax_rates SET rate_bps = 1000, effective_from = now() - interval '1 day' WHERE tenant_id = $1",
        [tenantId],
      );
      await db.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password)
       VALUES ($1, $2, 'cashier@public-order.test', 'Test Cashier', 'cashier', 'active', 'hash', 'hash', false)`,
        [cashierId, tenantId],
      );
      await db.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password)
         VALUES ($1, $2, 'owner@public-order.test', 'Test Owner', 'owner', 'active', 'hash', $3, false)`,
        [ownerId, tenantId, await bcrypt.hash('1234', 4)],
      );
      await db.query(
        `INSERT INTO tenants (id, name, slug, hostname, status, city, timezone, qr_base_url, order_expiry_minutes)
       VALUES ($1, 'Other Test Tenant', 'other-order-test', 'other-order.test', 'active', 'Jakarta', 'Asia/Jakarta', 'https://other-order.test/menu', 15)`,
        [otherTenantId],
      );
      await db.query(
        `INSERT INTO tax_rates (id, tenant_id, rate_bps, effective_from)
       VALUES ($1, $2, 1000, now() - interval '1 day')`,
        [randomUUID(), otherTenantId],
      );
      const categoryIds = [randomUUID(), randomUUID()];
      await db.query(
        `INSERT INTO categories (id, tenant_id, name, sort_order, is_active)
       VALUES ($1, $3, 'Test Food', 0, true), ($2, $4, 'Other Food', 0, true)`,
        [categoryIds[0], categoryIds[1], tenantId, otherTenantId],
      );
      await db.query(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, price, sort_order, is_active, is_available)
       VALUES ($1, $3, $5, 'Test Meal', 10000, 0, true, true),
              ($2, $4, $6, 'Other Meal', 20000, 0, true, true),
              ($7, $3, $5, 'Tracked Meal', 30000, 1, true, true)`,
        [
          menuId,
          otherMenuId,
          tenantId,
          otherTenantId,
          categoryIds[0],
          categoryIds[1],
          fefoMenuId,
        ],
      );
      for (const [index, token] of tableTokens.entries()) {
        await db.query(
          `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, true)`,
          [
            randomUUID(),
            index === 3 ? otherTenantId : tenantId,
            `T-${index}`,
            `Table ${index}`,
            token,
            index,
          ],
        );
      }
      const outbox = { enqueueOrderEvent: vi.fn() };
      const auth = { writeAudit: vi.fn() };
      const restaurant = {
        getConfigEntity: vi.fn(async (id: string) =>
          db.getRepository(RestaurantConfigEntity).findOneByOrFail({ id }),
        ),
        getQrisInstruction,
      };
      const inventory = new InventoryService(db, restaurant as never);
      const orders = new OrdersService(db, inventory as never, outbox as never);
      shifts = new CashierShiftService(db, auth as never);
      publicOrders = new PublicOrderService(
        db,
        restaurant as never,
        auth as never,
        inventory as never,
        outbox as never,
        shifts,
        orders,
        undefined as never,
        undefined as never,
      );
      payments = new PaymentService(
        db,
        restaurant as never,
        auth as never,
        undefined as never,
        outbox as never,
        shifts,
      );
      cashierOrders = new CashierOrderService(
        db,
        restaurant as never,
        auth as never,
        outbox as never,
        shifts,
        orders,
        publicOrders,
      );
      reports = new ReportingService(db);
      reviews = new ReviewsService(
        db,
        outbox as never,
        { isEnabled: () => false } as never,
        db.getRepository(ReviewEntity),
        db.getRepository(OrderEntity),
      );
      const module = await Test.createTestingModule({
        controllers: [
          PublicOrderController,
          PublicOrderTrackingController,
          PublicReviewsController,
        ],
        providers: [
          { provide: PublicOrderService, useValue: publicOrders },
          { provide: ReviewsService, useValue: reviews },
        ],
      }).compile();
      app = module.createNestApplication();
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(new StandardSchemaValidationPipe());
      app.useGlobalInterceptors(new ApiResponseInterceptor());
      app.useGlobalFilters(new ApiExceptionFilter());
      await app.init();
    }, 60_000);

    afterAll(async () => {
      await app?.close();
      await db?.destroy();
    });

    it('creates a cash order, replays the same key, rejects payload tampering and a missing key', async () => {
      const path = `/api/v1/public/tables/${tableTokens[0]}/orders`;
      const input = {
        customerName: 'Test Guest',
        customerPhone: '081234567890',
        paymentMethod: 'cash',
        items: [{ menuItemId: menuId, quantity: 1 }],
      };
      const key = randomUUID();
      const server = app.getHttpServer();
      const missing = await request(server).post(path).send(input);
      expect(missing.status).toBe(400);
      expect(missing.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

      const first = await request(server)
        .post(path)
        .set('Idempotency-Key', key)
        .send(input);
      expect(first.status).toBe(201);
      expect(first.body.data).toMatchObject({
        status: 'pending_payment',
        paymentStatus: 'pending_payment',
        subtotal: 10000,
        taxAmount: 1000,
        grandTotal: 11000,
      });
      expect(first.body.data.invoiceNumber).toMatch(/^[0-9]{8}-[0-9]{4}$/);
      const persisted = await db
        .getRepository(OrderEntity)
        .findOneByOrFail({ id: first.body.data.id });
      expect(persisted.customerPhone).toBe('+6281234567890');
      expect(persisted.tenantId).toBe(tenantId);
      expect(
        (
          await reports.overview(tenantId, {
            from: persisted.invoiceDate,
            to: persisted.invoiceDate,
          })
        ).finance.paidOrderCount,
      ).toBe(0);

      const replay = await request(server)
        .post(path)
        .set('Idempotency-Key', key)
        .send(input);
      expect(replay.status).toBe(201);
      expect(replay.headers['x-idempotent-replay']).toBe('true');
      expect(replay.body.data.id).toBe(first.body.data.id);
      const conflict = await request(server)
        .post(path)
        .set('Idempotency-Key', key)
        .send({ ...input, customerName: 'Changed' });
      expect(conflict.status).toBe(409);
      expect(conflict.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await db.getRepository(OrderEntity).countBy({ tenantId })).toBe(1);

      const tracking = await request(server).get(
        `/api/v1/public/orders/${first.body.data.trackingToken}`,
      );
      expect(tracking.status).toBe(200);
      expect(tracking.body.data.id).toBe(first.body.data.id);
    }, 30_000);

    it('rejects unknown public table and order tracking tokens', async () => {
      const server = app.getHttpServer();
      const unknownTable = await request(server)
        .post(`/api/v1/public/tables/${'x'.repeat(48)}/orders`)
        .set('Idempotency-Key', randomUUID())
        .send({
          customerPhone: '081234567890',
          paymentMethod: 'cash',
          items: [{ menuItemId: menuId, quantity: 1 }],
        });
      expect(unknownTable.status).toBe(404);
      const unknownOrder = await request(server).get(
        `/api/v1/public/orders/${'x'.repeat(48)}`,
      );
      expect(unknownOrder.status).toBe(404);
    });

    it('limits a table to three pending orders and scopes menus and idempotency by tenant', async () => {
      for (let index = 0; index < 3; index++) {
        await expect(
          publicOrders.createPublicOrder(
            tableTokens[1]!,
            orderInput(),
            randomUUID(),
            null,
          ),
        ).resolves.toMatchObject({ replay: false });
      }
      await expect(
        publicOrders.createPublicOrder(
          tableTokens[1]!,
          orderInput(),
          randomUUID(),
          null,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'TABLE_PENDING_ORDER_LIMIT' },
      });
      await expect(
        publicOrders.createPublicOrder(
          tableTokens[2]!,
          orderInput(otherMenuId),
          randomUUID(),
          null,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'MENU_ITEM_UNAVAILABLE' },
      });
      const other = await publicOrders.createPublicOrder(
        tableTokens[3]!,
        orderInput(otherMenuId),
        randomUUID(),
        null,
      );
      expect(other.data.grandTotal).toBe(22000);
      expect(
        (
          await db
            .getRepository(OrderEntity)
            .findOneByOrFail({ id: other.data.id })
        ).tenantId,
      ).toBe(otherTenantId);
    }, 30_000);

    it('reports unavailable manual QRIS and persists its pending proof instructions when configured', async () => {
      await expect(
        publicOrders.createPublicOrder(
          tableTokens[2]!,
          orderInput(menuId, 'qris'),
          randomUUID(),
          null,
        ),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'QRIS_UNAVAILABLE' },
      });
      getQrisInstruction.mockResolvedValueOnce({
        qrisUrl: 'https://example.test/qris',
        payload: 'test-qris-payload',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      });
      const result = await publicOrders.createPublicOrder(
        tableTokens[2]!,
        orderInput(menuId, 'qris'),
        randomUUID(),
        null,
      );
      expect(result.data).toMatchObject({
        paymentStatus: 'pending_proof',
        qris: { mode: 'manual_proof', qrisUrl: 'https://example.test/qris' },
      });
    }, 30_000);

    it('requires an open shift, settles cash once, advances fulfillment and updates reporting', async () => {
      const created = await publicOrders.createPublicOrder(
        tableTokens[2]!,
        orderInput(),
        randomUUID(),
        null,
      );
      const orderId = created.data.id;
      await expect(
        payments.confirmCash(orderId, cashier, randomUUID(), null),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'SHIFT_REQUIRED' },
      });
      const opened = await shifts.open(
        cashier,
        { openingCash: 200000 },
        randomUUID(),
        null,
      );
      expect(opened).toMatchObject({ status: 'open', openingCash: 200000 });
      if (!('id' in opened)) throw new Error('Expected a new cashier shift');
      const key = randomUUID();
      const paid = await payments.confirmCash(orderId, cashier, key, null);
      expect(paid).toMatchObject({ status: 'paid', paymentStatus: 'paid' });
      await expect(
        payments.confirmCash(orderId, cashier, key, null),
      ).resolves.toMatchObject({ replay: true, data: paid });
      await expect(
        payments.confirmCash(orderId, cashier, randomUUID(), null),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'PAYMENT_ALREADY_SETTLED' },
      });
      const persisted = await db
        .getRepository(OrderEntity)
        .findOneByOrFail({ id: orderId });
      expect(
        (
          await reports.overview(tenantId, {
            from: persisted.invoiceDate,
            to: persisted.invoiceDate,
          })
        ).finance.paidOrderCount,
      ).toBe(1);
      for (const status of ['processing', 'ready', 'delivered'] as const) {
        await expect(
          payments.transition(orderId, { status }, cashier, randomUUID(), null),
        ).resolves.toMatchObject({ status });
      }
      const [trackingView, cashierView, receiptView] = await Promise.all([
        request(app.getHttpServer()).get(
          `/api/v1/public/orders/${created.data.trackingToken}`,
        ),
        cashierOrders.getForCashier(cashier, orderId, null),
        cashierOrders.receipt(cashier, orderId),
      ]);
      expect(trackingView.status).toBe(200);
      expect(trackingView.body.data).toMatchObject({
        invoiceNumber: persisted.invoiceNumber,
        grandTotal: 11000,
        paymentStatus: 'paid',
        status: 'delivered',
      });
      expect(cashierView).toMatchObject({
        invoiceNumber: persisted.invoiceNumber,
        grandTotal: 11000,
        paymentStatus: 'paid',
        status: 'delivered',
      });
      expect(receiptView).toMatchObject({
        invoiceNumber: persisted.invoiceNumber,
        grandTotal: 11000,
        subtotal: 10000,
        taxAmount: 1000,
      });
      expect(trackingView.body.data.items[0]).toMatchObject({
        menuName: 'Test Meal',
        quantity: 1,
      });
      expect(cashierView.items[0]).toMatchObject({
        menuName: 'Test Meal',
        quantity: 1,
      });
      expect(receiptView.items[0]).toMatchObject({
        menuName: 'Test Meal',
        quantity: 1,
      });
      const closed = await shifts.close(
        cashier,
        opened.id,
        { countedCash: 211000 },
        randomUUID(),
        null,
      );
      expect(closed).toMatchObject({
        status: 'closed',
        cashSales: 11000,
        transactionCount: 1,
        variance: 0,
      });
      await expect(
        payments.transition(
          orderId,
          { status: 'processing' },
          cashier,
          randomUUID(),
          null,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'ORDER_STATUS_TRANSITION_INVALID' },
      });
      const afterClose = await publicOrders.createPublicOrder(
        tableTokens[2]!,
        orderInput(),
        randomUUID(),
        null,
      );
      await expect(
        payments.confirmCash(afterClose.data.id, cashier, randomUUID(), null),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'SHIFT_REQUIRED' },
      });
      await expect(
        cashierOrders.voidOrder(
          cashier,
          afterClose.data.id,
          { reason: 'Closed shift' },
          '1234',
          randomUUID(),
          null,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'SHIFT_REQUIRED' },
      });
      await expect(
        cashierOrders.createAdditionalOrder(
          cashier,
          afterClose.data.id,
          { paymentMethod: 'cash', items: orderInput().items },
          randomUUID(),
          null,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'SHIFT_REQUIRED' },
      });
    }, 30_000);

    it('checks stock at order time and consumes FEFO batches exactly once on payment', async () => {
      const ingredientId = randomUUID();
      const purchaseId = randomUUID();
      const firstItemId = randomUUID();
      const secondItemId = randomUUID();
      const firstBatchId = randomUUID();
      const secondBatchId = randomUUID();
      const earlyExpiry = new Date(Date.now() + 10 * 86400_000)
        .toISOString()
        .slice(0, 10);
      const lateExpiry = new Date(Date.now() + 20 * 86400_000)
        .toISOString()
        .slice(0, 10);
      await db.query(
        `INSERT INTO ingredients (id, tenant_id, name, base_unit, requires_expiry, low_stock_threshold, is_active)
         VALUES ($1, $2, 'Tracked Ingredient', 'piece', true, 0, true)`,
        [ingredientId, tenantId],
      );
      await db.query(
        `INSERT INTO menu_recipes (menu_item_id, tenant_id, revision, updated_by)
         VALUES ($1, $2, 1, $3)`,
        [fefoMenuId, tenantId, cashierId],
      );
      await db.query(
        `INSERT INTO menu_recipe_components (id, tenant_id, menu_item_id, ingredient_id, quantity)
         VALUES ($1, $2, $3, $4, 15)`,
        [randomUUID(), tenantId, fefoMenuId, ingredientId],
      );
      await db.query(
        `INSERT INTO purchases (id, tenant_id, status, purchased_on, created_by, received_by, received_at, recorded_received_at)
         VALUES ($1, $2, 'received', CURRENT_DATE, $3, $3, now(), now())`,
        [purchaseId, tenantId, cashierId],
      );
      for (const [itemId, batchId, cost, expiry] of [
        [firstItemId, firstBatchId, 1000, earlyExpiry],
        [secondItemId, secondBatchId, 3000, lateExpiry],
      ] as const) {
        await db.query(
          `INSERT INTO purchase_items (id, tenant_id, purchase_id, ingredient_id, ingredient_name_snapshot, base_unit_snapshot, quantity, total_cost, expires_on)
           VALUES ($1, $2, $3, $4, 'Tracked Ingredient', 'piece', 10, $5, $6)`,
          [itemId, tenantId, purchaseId, ingredientId, cost, expiry],
        );
        await db.query(
          `INSERT INTO stock_batches (id, tenant_id, ingredient_id, purchase_item_id, original_quantity, remaining_quantity, original_cost, remaining_cost, expires_on, received_at)
           VALUES ($1, $2, $3, $4, 10, 10, $5, $5, $6, now())`,
          [batchId, tenantId, ingredientId, itemId, cost, expiry],
        );
      }
      const created = await publicOrders.createPublicOrder(
        tableTokens[4]!,
        orderInput(fefoMenuId),
        randomUUID(),
        null,
      );
      const orderId = created.data.id;
      expect(created.data.grandTotal).toBe(33000);
      expect(
        await db.getRepository(OrderItemIngredientSnapshotEntity).countBy({
          tenantId,
          ingredientId,
        }),
      ).toBe(1);
      expect(
        (
          await db.getRepository(StockBatchEntity).findOneByOrFail({
            id: firstBatchId,
          })
        ).remainingQuantity,
      ).toBe(10);
      const opened = await shifts.open(
        cashier,
        { openingCash: 0 },
        randomUUID(),
        null,
      );
      if (!('id' in opened)) throw new Error('Expected a new cashier shift');
      const key = randomUUID();
      const paid = await payments.confirmCash(orderId, cashier, key, null);
      expect(paid).toMatchObject({
        status: 'paid',
        actualHpp: 2500,
        hppComplete: true,
      });
      const balances = await db.getRepository(StockBatchEntity).find({
        where: { tenantId, ingredientId },
      });
      expect(
        balances.map((batch) => [batch.id, batch.remainingQuantity]),
      ).toEqual(
        expect.arrayContaining([
          [firstBatchId, 0],
          [secondBatchId, 5],
        ]),
      );
      expect(
        (await db.getRepository(StockConsumptionEntity).findBy({ orderId }))
          .map((row) => row.cost)
          .sort((a, b) => a - b),
      ).toEqual([1000, 1500]);
      await expect(
        payments.confirmCash(orderId, cashier, key, null),
      ).resolves.toMatchObject({ replay: true });
      expect(
        await db.getRepository(StockConsumptionEntity).countBy({ orderId }),
      ).toBe(2);
      const persisted = await db
        .getRepository(OrderEntity)
        .findOneByOrFail({ id: orderId });
      const report = await reports.overview(tenantId, {
        from: persisted.invoiceDate,
        to: persisted.invoiceDate,
      });
      expect(report.finance).toMatchObject({
        salesBeforeTax: 40_000,
        taxCollected: 4_000,
        totalCollected: 44_000,
        hpp: {
          actualHpp: 2500,
          coveredSalesBeforeTax: 30_000,
          estimatedGrossProfit: 27_500,
        },
      });
      await shifts.close(
        cashier,
        opened.id,
        { countedCash: 33000 },
        randomUUID(),
        null,
      );
    }, 30_000);

    it('authorizes void with Owner PIN and creates separate cash and QRIS cashier invoices', async () => {
      const opened = await shifts.open(
        cashier,
        { openingCash: 0 },
        randomUUID(),
        null,
      );
      if (!('id' in opened)) throw new Error('Expected a new cashier shift');
      const source = await publicOrders.createPublicOrder(
        tableTokens[4]!,
        orderInput(),
        randomUUID(),
        null,
      );
      await expect(
        cashierOrders.voidOrder(
          cashier,
          source.data.id,
          { reason: 'Wrong order' },
          '0000',
          randomUUID(),
          null,
        ),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: 'OWNER_PIN_INVALID' },
      });
      const voided = await cashierOrders.voidOrder(
        cashier,
        source.data.id,
        { reason: 'Wrong order' },
        '1234',
        randomUUID(),
        null,
      );
      expect(voided).toMatchObject({ status: 'voided', reason: 'Wrong order' });
      const active = await publicOrders.createPublicOrder(
        tableTokens[4]!,
        orderInput(),
        randomUUID(),
        null,
      );
      const cash = await cashierOrders.createAdditionalOrder(
        cashier,
        active.data.id,
        { paymentMethod: 'cash', items: orderInput().items },
        randomUUID(),
        null,
      );
      expect(cash.data).toMatchObject({
        source: 'cashier',
        sourceOrderId: active.data.id,
        paymentMethod: 'cash',
      });
      expect(cash.data.invoiceNumber).not.toBe(active.data.invoiceNumber);
      await expect(
        cashierOrders.receipt(cashier, cash.data.id),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'RECEIPT_NOT_AVAILABLE' },
      });
      await payments.confirmCash(cash.data.id, cashier, randomUUID(), null);
      const receipt = await cashierOrders.receipt(cashier, cash.data.id);
      expect(receipt).toMatchObject({
        invoiceNumber: cash.data.invoiceNumber,
        grandTotal: 11000,
        paymentMethod: 'cash',
      });
      getQrisInstruction.mockResolvedValueOnce({
        qrisUrl: 'https://example.test/qris',
        payload: 'staff-qris-payload',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      });
      const qris = await cashierOrders.createAdditionalOrder(
        cashier,
        active.data.id,
        { paymentMethod: 'qris', items: orderInput().items },
        randomUUID(),
        null,
      );
      expect(qris.data).toMatchObject({
        source: 'cashier',
        paymentMethod: 'qris',
        paymentStatus: 'pending_payment',
      });
      const settled = await payments.confirmManualQris(
        qris.data.id,
        { externalVerificationConfirmed: true },
        cashier,
        randomUUID(),
        null,
      );
      expect(settled).toMatchObject({ status: 'paid', paymentStatus: 'paid' });
      await shifts.close(
        cashier,
        opened.id,
        { countedCash: 11000 },
        randomUUID(),
        null,
      );
    }, 30_000);

    it('validates public reviews, requires payment, and rejects a duplicate rating-only submission', async () => {
      const opened = await shifts.open(
        cashier,
        { openingCash: 0 },
        randomUUID(),
        null,
      );
      if (!('id' in opened)) throw new Error('Expected a new cashier shift');
      const created = await publicOrders.createPublicOrder(
        tableTokens[4]!,
        orderInput(),
        randomUUID(),
        null,
      );
      const token = created.data.trackingToken;
      const path = `/api/v1/public/orders/${token}/review`;
      const server = app.getHttpServer();
      for (const rating of [0, 6]) {
        const invalid = await request(server).post(path).send({ rating });
        expect(invalid.status).toBe(400);
      }
      const unknown = await request(server)
        .post(`/api/v1/public/orders/${'x'.repeat(48)}/review`)
        .send({ rating: 5 });
      expect(unknown.status).toBe(404);
      const unpaid = await request(server).post(path).send({ rating: 5 });
      expect(unpaid.status).toBe(409);
      expect(unpaid.body.error.code).toBe('ORDER_NOT_PAID');
      await payments.confirmCash(created.data.id, cashier, randomUUID(), null);
      const submitted = await request(server).post(path).send({ rating: 5 });
      expect(submitted.status).toBe(201);
      expect(submitted.body.data).toMatchObject({ rating: 5 });
      const duplicate = await request(server).post(path).send({ rating: 5 });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.error.code).toBe('REVIEW_ALREADY_EXISTS');
      expect(
        await db
          .getRepository(ReviewEntity)
          .countBy({ orderId: created.data.id }),
      ).toBe(1);
      const review = await db.getRepository(ReviewEntity).findOneByOrFail({
        orderId: created.data.id,
      });
      const labeled = await reviews.setManualSentiment(
        tenantId,
        ownerId,
        review.id,
        { sentiment: ReviewSentimentLabel.POSITIVE },
      );
      expect(labeled).toMatchObject({ manualSentiment: 'positive' });
      expect(await reviews.exportLabeledDataset(tenantId)).toHaveLength(1);
      expect(await reviews.exportLabeledDataset(otherTenantId)).toHaveLength(0);
      await expect(
        reviews.setManualSentiment(otherTenantId, ownerId, review.id, {
          sentiment: ReviewSentimentLabel.NEGATIVE,
        }),
      ).rejects.toMatchObject({ status: 404 });
      await shifts.close(
        cashier,
        opened.id,
        { countedCash: 11000 },
        randomUUID(),
        null,
      );
    }, 30_000);
  },
);
