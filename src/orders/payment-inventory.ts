import { randomUUID } from 'node:crypto';
import { In, type EntityManager } from 'typeorm';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import { IngredientEntity } from '../inventory/entities/ingredient.entity.js';
import { InventoryShortageEntity } from '../inventory/entities/inventory-shortage.entity.js';
import { OrderItemIngredientSnapshotEntity } from '../inventory/entities/order-item-ingredient-snapshot.entity.js';
import { StockBatchEntity } from '../inventory/entities/stock-batch.entity.js';
import { StockConsumptionEntity } from '../inventory/entities/stock-consumption.entity.js';
import { StockLedgerEntryEntity } from '../inventory/entities/stock-ledger-entry.entity.js';
import type { OrderEntity } from './entities/order.entity.js';
import { OrderItemEntity } from './entities/order-item.entity.js';
import { restaurantNotReady } from './payment-errors.js';

export async function consumeInventory(
  manager: EntityManager,
  order: OrderEntity,
  user?: AuthenticatedUser | null,
  requestId?: string | null,
) {
  const items = await manager.getRepository(OrderItemEntity).find({
    where: { tenantId: order.tenantId, orderId: order.id },
    order: { sortOrder: 'ASC', id: 'ASC' },
  });
  const snapshots = await manager
    .getRepository(OrderItemIngredientSnapshotEntity)
    .find({
      where: {
        tenantId: order.tenantId,
        orderItemId: In(items.map((item) => item.id)),
      },
      order: { id: 'ASC' },
    });
  const byItem = new Map<string, OrderItemIngredientSnapshotEntity[]>();
  for (const snapshot of snapshots)
    byItem.set(snapshot.orderItemId, [
      ...(byItem.get(snapshot.orderItemId) ?? []),
      snapshot,
    ]);
  const config = await manager
    .getRepository(RestaurantConfigEntity)
    .findOne({ where: { id: order.tenantId } });
  if (!config) throw restaurantNotReady();
  const today = formatLocalDate(new Date(), config.timezone);
  const requirements = snapshots
    .slice()
    .sort(
      (a, b) =>
        a.ingredientId.localeCompare(b.ingredientId) ||
        a.orderItemId.localeCompare(b.orderItemId) ||
        a.id.localeCompare(b.id),
    );
  const hppByItem = new Map<string, bigint>();
  const completeByItem = new Map(
    items.map((item) => [item.id, item.inventoryTracked]),
  );
  let shortageCount = 0;
  for (const snapshot of requirements) {
    let remaining = BigInt(snapshot.totalQuantity);
    let allocated = 0n;
    let cost = 0n;
    const batches = await manager
      .getRepository(StockBatchEntity)
      .createQueryBuilder('batch')
      .where('batch.ingredient_id = :ingredientId', {
        ingredientId: snapshot.ingredientId,
      })
      .andWhere('batch.tenant_id = :tenantId', {
        tenantId: order.tenantId,
      })
      .andWhere('batch.remaining_quantity > 0')
      .andWhere('(batch.expires_on IS NULL OR batch.expires_on >= :today)', {
        today,
      })
      .orderBy('CASE WHEN batch.expires_on IS NULL THEN 1 ELSE 0 END', 'ASC')
      .addOrderBy('batch.expires_on', 'ASC')
      .addOrderBy('batch.received_at', 'ASC')
      .addOrderBy('batch.id', 'ASC')
      .setLock('pessimistic_write')
      .getMany();
    for (const batch of batches) {
      if (remaining <= 0n) break;
      const available = BigInt(batch.remainingQuantity);
      const quantity = available < remaining ? available : remaining;
      const batchRemainingCost = BigInt(batch.remainingCost);
      const batchCost =
        quantity === available
          ? batchRemainingCost
          : roundHalfUpCost(batchRemainingCost, quantity, available);
      batch.remainingQuantity = Number(available - quantity);
      batch.remainingCost = Number(batchRemainingCost - batchCost);
      await manager.getRepository(StockBatchEntity).save(batch);
      await manager.getRepository(StockConsumptionEntity).save({
        id: randomUUID(),
        tenantId: order.tenantId,
        orderId: order.id,
        orderItemId: snapshot.orderItemId,
        ingredientSnapshotId: snapshot.id,
        stockBatchId: batch.id,
        quantity: Number(quantity),
        cost: Number(batchCost),
      });
      await manager.getRepository(StockLedgerEntryEntity).save({
        id: randomUUID(),
        tenantId: order.tenantId,
        ingredientId: snapshot.ingredientId,
        batchId: batch.id,
        movementType: 'sale_consumed',
        quantityDelta: -Number(quantity),
        costDelta: -Number(batchCost),
        sourceType: 'order',
        sourceId: order.id,
        actorUserId: user?.id ?? null,
        requestId: requestId ?? null,
        effectiveAt: new Date(),
      });
      allocated += quantity;
      cost += batchCost;
      remaining -= quantity;
    }
    hppByItem.set(
      snapshot.orderItemId,
      (hppByItem.get(snapshot.orderItemId) ?? 0n) + cost,
    );
    if (remaining > 0n) {
      shortageCount += 1;
      completeByItem.set(snapshot.orderItemId, false);
      const ingredient = await manager
        .getRepository(IngredientEntity)
        .findOneBy({
          tenantId: order.tenantId,
          id: snapshot.ingredientId,
        });
      await manager.getRepository(InventoryShortageEntity).save({
        id: randomUUID(),
        tenantId: order.tenantId,
        orderId: order.id,
        orderItemId: snapshot.orderItemId,
        ingredientId: snapshot.ingredientId,
        ingredientNameSnapshot:
          ingredient?.name ?? snapshot.ingredientNameSnapshot,
        requiredQuantity: Number(snapshot.totalQuantity),
        allocatedQuantity: Number(allocated),
        missingQuantity: Number(remaining),
        resolvedAt: null,
      });
    }
  }
  for (const item of items) {
    const actualHpp = hppByItem.get(item.id) ?? 0n;
    item.actualHpp = Number(actualHpp);
    item.hppComplete = completeByItem.get(item.id) ?? false;
    await manager.getRepository(OrderItemEntity).save(item);
  }
  const total = [...hppByItem.values()].reduce((sum, value) => sum + value, 0n);
  const complete =
    items.length > 0 &&
    items.every((item) => completeByItem.get(item.id) === true);
  return { actualHpp: Number(total), complete, shortageCount };
}

function roundHalfUpCost(
  cost: bigint,
  quantity: bigint,
  available: bigint,
): bigint {
  return (cost * quantity + available / 2n) / available;
}

function formatLocalDate(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}
