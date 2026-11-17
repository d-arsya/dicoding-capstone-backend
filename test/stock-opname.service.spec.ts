import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { UserEntity } from '../src/auth/entities/user.entity.js';
import { UserRole, UserStatus } from '../src/auth/auth.types.js';
import { RestaurantConfigEntity } from '../src/restaurant/entities/restaurant-config.entity.js';
import { IdempotencyRecordEntity } from '../src/orders/entities/idempotency-record.entity.js';
import { IngredientEntity } from '../src/inventory/entities/ingredient.entity.js';
import { InventoryShortageEntity } from '../src/inventory/entities/inventory-shortage.entity.js';
import { StockBatchEntity } from '../src/inventory/entities/stock-batch.entity.js';
import { StockLedgerEntryEntity } from '../src/inventory/entities/stock-ledger-entry.entity.js';
import { StockOpnameLineEntity } from '../src/inventory/entities/stock-opname-line.entity.js';
import { StockOpnameEntity } from '../src/inventory/entities/stock-opname.entity.js';
import { StockOpnameService } from '../src/inventory/stock-opname.service.js';
import {
  createMigrationTestDataSource,
  stockOpnameMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

describe.skipIf(!databaseUrl)('stock opname service', () => {
  it('posts loss and gain exactly once with batch costs preserved', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      stockOpnameMigrations,
      [
        UserEntity,
        RestaurantConfigEntity,
        IdempotencyRecordEntity,
        IngredientEntity,
        InventoryShortageEntity,
        StockBatchEntity,
        StockLedgerEntryEntity,
        StockOpnameEntity,
        StockOpnameLineEntity,
      ],
    );
    try {
      await dataSource.runMigrations();
      const userId = randomUUID();
      const ingredientId = randomUUID();
      const purchaseId = randomUUID();
      const purchaseItemId = randomUUID();
      const batchId = randomUUID();
      await dataSource.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password) VALUES ($1, $2, 'admin@opname.test', 'Admin Test', 'admin', 'active', 'hash', 'hash', false)`,
        [userId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO ingredients (id, tenant_id, name, base_unit, requires_expiry, low_stock_threshold, is_active) VALUES ($1, $2, 'Ayam', 'gram', false, 0, true)`,
        [ingredientId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO purchases (id, tenant_id, status, purchased_on, created_by, received_by, received_at, recorded_received_at) VALUES ($1, $2, 'received', '2026-11-17', $3, $3, now(), now())`,
        [purchaseId, tenantId, userId],
      );
      await dataSource.query(
        `INSERT INTO purchase_items (id, tenant_id, purchase_id, ingredient_id, ingredient_name_snapshot, base_unit_snapshot, quantity, total_cost) VALUES ($1, $2, $3, $4, 'Ayam', 'gram', 100, 1000)`,
        [purchaseItemId, tenantId, purchaseId, ingredientId],
      );
      await dataSource.query(
        `INSERT INTO stock_batches (id, tenant_id, ingredient_id, purchase_item_id, original_quantity, remaining_quantity, original_cost, remaining_cost, received_at) VALUES ($1, $2, $3, $4, 100, 100, 1000, 1000, now())`,
        [batchId, tenantId, ingredientId, purchaseItemId],
      );

      const service = new StockOpnameService(
        dataSource,
        { writeAudit: vi.fn() } as never,
        {
          getConfigEntity: vi.fn().mockResolvedValue({
            id: tenantId,
            timezone: 'Asia/Jakarta',
          }),
        } as never,
      );
      const actor = {
        id: userId,
        tenantId,
        email: 'admin@opname.test',
        displayName: 'Admin Test',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        sessionId: randomUUID(),
        mustChangePassword: false,
      };

      let loss = await service.create(actor, { scope: 'full' }, null);
      await expect(
        service.create(actor, { scope: 'full' }, null),
      ).rejects.toMatchObject({ response: { code: 'STOCK_OPNAME_ACTIVE' } });
      loss = await service.count(actor, loss.id, ingredientId, {
        expectedRevision: loss.revision,
        countedQuantity: 80,
      });
      loss = await service.updateLine(actor, loss.id, ingredientId, {
        expectedRevision: loss.revision,
        reason: 'damaged',
      });
      const key = randomUUID();
      const postedLoss = await service.post(
        actor,
        loss.id,
        { expectedRevision: loss.revision },
        key,
        null,
      );
      expect('status' in postedLoss && postedLoss.status).toBe('posted');
      const replay = await service.post(
        actor,
        loss.id,
        { expectedRevision: loss.revision },
        key,
        null,
      );
      expect('replay' in replay && replay.replay).toBe(true);
      expect(
        await dataSource.query(
          `SELECT remaining_quantity, remaining_cost FROM stock_batches WHERE id = $1`,
          [batchId],
        ),
      ).toEqual([{ remaining_quantity: '80', remaining_cost: '800' }]);

      let gain = await service.create(actor, { scope: 'full' }, null);
      gain = await service.count(actor, gain.id, ingredientId, {
        expectedRevision: gain.revision,
        countedQuantity: 100,
      });
      gain = await service.updateLine(actor, gain.id, ingredientId, {
        expectedRevision: gain.revision,
        gainTotalCost: 300,
      });
      const postedGain = await service.post(
        actor,
        gain.id,
        { expectedRevision: gain.revision },
        randomUUID(),
        null,
      );
      expect('status' in postedGain && postedGain.status).toBe('posted');
      const movements = (await dataSource.query(
        `SELECT movement_type, quantity_delta, cost_delta FROM stock_ledger_entries WHERE source_type = 'stock_opname' ORDER BY movement_type`,
      )) as Array<Record<string, string>>;
      expect(movements).toEqual([
        {
          movement_type: 'opname_gain',
          quantity_delta: '20',
          cost_delta: '300',
        },
        {
          movement_type: 'opname_loss',
          quantity_delta: '-20',
          cost_delta: '-200',
        },
      ]);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
