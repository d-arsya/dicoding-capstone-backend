import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  UserRole,
  UserStatus,
  type AuthenticatedUser,
} from '../src/auth/auth.types.js';
import { UserEntity } from '../src/auth/entities/user.entity.js';
import { IngredientEntity } from '../src/inventory/entities/ingredient.entity.js';
import { PurchaseEntity } from '../src/inventory/entities/purchase.entity.js';
import { PurchaseItemEntity } from '../src/inventory/entities/purchase-item.entity.js';
import { StockBatchEntity } from '../src/inventory/entities/stock-batch.entity.js';
import { StockLedgerEntryEntity } from '../src/inventory/entities/stock-ledger-entry.entity.js';
import { IngredientService } from '../src/inventory/ingredient.service.js';
import {
  ingredientCreateSchema,
  ingredientListSchema,
  purchaseCreateSchema,
  purchaseReceiveSchema,
} from '../src/inventory/inventory.schemas.js';
import { PurchaseService } from '../src/inventory/purchase.service.js';
import { RestaurantConfigEntity } from '../src/restaurant/entities/restaurant-config.entity.js';
import {
  createMigrationTestDataSource,
  recommendationTrackingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const adminId = 'a1f5d211-6d61-4b7c-9c3e-4f4a2a5db008';
const admin: AuthenticatedUser = {
  id: adminId,
  tenantId,
  email: 'admin@inventory.test',
  displayName: 'Inventory Admin',
  role: UserRole.ADMIN,
  status: UserStatus.ACTIVE,
  sessionId: randomUUID(),
  mustChangePassword: false,
};

function localDate(date: Date) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

describe.skipIf(!databaseUrl)('inventory purchase flow (Postgres)', () => {
  let db: DataSource;
  let ingredients: IngredientService;
  let purchases: PurchaseService;
  const auth = { writeAudit: vi.fn() };

  beforeAll(async () => {
    db = await createMigrationTestDataSource(
      databaseUrl!,
      recommendationTrackingMigrations,
      [
        UserEntity,
        RestaurantConfigEntity,
        IngredientEntity,
        PurchaseEntity,
        PurchaseItemEntity,
        StockBatchEntity,
        StockLedgerEntryEntity,
      ],
    );
    await db.runMigrations();
    await db.query(
      `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password)
       VALUES ($1, $2, 'admin@inventory.test', 'Inventory Admin', 'admin', 'active', 'hash', 'hash', false)`,
      [adminId, tenantId],
    );
    const restaurant = {
      getConfigEntity: (id: string) =>
        db.getRepository(RestaurantConfigEntity).findOneByOrFail({ id }),
    };
    ingredients = new IngredientService(db, auth as never, restaurant as never);
    purchases = new PurchaseService(db, auth as never, restaurant as never);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
  });

  it('creates a searchable ingredient, receives a purchase once, and updates valid stock', async () => {
    const name = `Ingredient ${randomUUID()}`;
    const created = await ingredients.createIngredient(
      admin,
      ingredientCreateSchema.parse({
        name,
        baseUnit: 'piece',
        requiresExpiry: true,
        lowStockThreshold: 5,
      }),
      null,
    );
    expect(created).toMatchObject({ name, baseUnit: 'piece' });
    const listed = await ingredients.listIngredients(
      tenantId,
      ingredientListSchema.parse({ search: name }),
    );
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]).toMatchObject({ id: created.id });
    await expect(
      ingredients.createIngredient(
        admin,
        ingredientCreateSchema.parse({ name, baseUnit: 'piece' }),
        null,
      ),
    ).rejects.toMatchObject({ status: 409 });

    const purchasedOn = localDate(new Date());
    const expiresOn = localDate(new Date(Date.now() + 7 * 86400_000));
    const draft = await purchases.createPurchase(
      admin,
      purchaseCreateSchema.parse({
        purchasedOn,
        items: [
          {
            ingredientId: created.id,
            quantity: 20,
            totalCost: 4000,
            expiresOn,
          },
        ],
      }),
      null,
    );
    expect(draft).toMatchObject({ status: 'draft' });
    expect(
      (await ingredients.getIngredient(tenantId, created.id)).stock
        .validQuantity,
    ).toBe(0);
    const key = randomUUID();
    const received = await purchases.receivePurchase(
      admin,
      draft.id,
      purchaseReceiveSchema.parse({ receivedAt: new Date().toISOString() }),
      key,
      null,
    );
    expect(received).toMatchObject({
      replay: false,
      data: { status: 'received' },
    });
    expect(
      (await ingredients.getIngredient(tenantId, created.id)).stock
        .validQuantity,
    ).toBe(20);
    const batch = await db.getRepository(StockBatchEntity).findOneByOrFail({
      tenantId,
      ingredientId: created.id,
    });
    expect(batch).toMatchObject({ remainingQuantity: 20, remainingCost: 4000 });
    expect(
      await db.getRepository(StockLedgerEntryEntity).countBy({
        tenantId,
        ingredientId: created.id,
        movementType: 'purchase_received',
      }),
    ).toBe(1);
    await expect(
      purchases.receivePurchase(
        admin,
        draft.id,
        purchaseReceiveSchema.parse({ receivedAt: received.data.receivedAt }),
        key,
        null,
      ),
    ).resolves.toMatchObject({ replay: true });
    expect(
      await db.getRepository(StockBatchEntity).countBy({
        tenantId,
        ingredientId: created.id,
      }),
    ).toBe(1);
  }, 30_000);
});
