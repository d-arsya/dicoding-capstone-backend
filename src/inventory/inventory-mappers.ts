import { ServiceUnavailableException } from '@nestjs/common';
import type { IngredientEntity } from './entities/ingredient.entity.js';
import type { PurchaseItemEntity } from './entities/purchase-item.entity.js';
import type { PurchaseEntity } from './entities/purchase.entity.js';
import type { StockBatchEntity } from './entities/stock-batch.entity.js';
import type { StockLedgerEntryEntity } from './entities/stock-ledger-entry.entity.js';

export function toPurchase(
  purchase: PurchaseEntity,
  items: PurchaseItemEntity[],
) {
  return {
    id: purchase.id,
    status: purchase.status,
    purchasedOn: purchase.purchasedOn,
    supplierName: purchase.supplierName,
    referenceNumber: purchase.referenceNumber,
    note: purchase.note,
    createdBy: purchase.createdBy,
    receivedBy: purchase.receivedBy,
    receivedAt: purchase.receivedAt?.toISOString() ?? null,
    recordedReceivedAt: purchase.recordedReceivedAt?.toISOString() ?? null,
    items: items.map((item) => ({
      id: item.id,
      ingredientId: item.ingredientId,
      ingredientName: item.ingredientNameSnapshot,
      baseUnit: item.baseUnitSnapshot,
      quantity: item.quantity,
      totalCost: item.totalCost,
      expiresOn: item.expiresOn,
    })),
    totalCost: items.reduce((sum, item) => sum + item.totalCost, 0),
  };
}

export function toIngredient(ingredient: IngredientEntity) {
  return {
    id: ingredient.id,
    name: ingredient.name,
    baseUnit: ingredient.baseUnit,
    requiresExpiry: ingredient.requiresExpiry,
    lowStockThreshold: ingredient.lowStockThreshold,
    isActive: ingredient.isActive,
  };
}

export function toBatch(batch: StockBatchEntity, today: string) {
  const status =
    batch.remainingQuantity === 0
      ? 'depleted'
      : batch.expiresOn && batch.expiresOn < today
        ? 'expired'
        : 'available';
  return {
    id: batch.id,
    ingredientId: batch.ingredientId,
    originalQuantity: batch.originalQuantity,
    remainingQuantity: batch.remainingQuantity,
    originalCost: batch.originalCost,
    remainingCost: batch.remainingCost,
    expiresOn: batch.expiresOn,
    receivedAt: batch.receivedAt.toISOString(),
    status,
  };
}

export function toLedger(entry: StockLedgerEntryEntity) {
  return {
    id: entry.id,
    ingredientId: entry.ingredientId,
    batchId: entry.batchId,
    movementType: entry.movementType,
    quantityDelta: entry.quantityDelta,
    costDelta: entry.costDelta,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    actorUserId: entry.actorUserId,
    requestId: entry.requestId,
    effectiveAt: entry.effectiveAt.toISOString(),
    recordedAt: entry.recordedAt.toISOString(),
  };
}

export function emptyStock(threshold: number) {
  return {
    validQuantity: 0,
    expiredQuantity: 0,
    lowStockThreshold: threshold,
    stockStatus: 'out_of_stock',
  };
}

export function toSafeNumber(value: bigint) {
  const number = Number(value);
  if (!Number.isSafeInteger(number))
    throw new ServiceUnavailableException({
      code: 'RESTAURANT_NOT_READY',
      message: 'Inventory value exceeds JSON safe integer range',
    });
  return number;
}

export function formatLocalDate(date: Date, timezone: string): string {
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

export function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
