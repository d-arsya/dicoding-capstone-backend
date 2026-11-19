import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';
import type { RestaurantService } from '../restaurant/restaurant.service.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import {
  OrderEntity,
  type OrderPaymentStatus,
} from './entities/order.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import { PaymentStatusHistoryEntity } from './entities/payment-status-history.entity.js';
import { idempotencyReused } from './payment-errors.js';

export const IDEMPOTENCY_RETENTION_MS = 24 * 60 * 60 * 1000;

export async function findPublicOrder(
  dataSource: DataSource,
  restaurantService: RestaurantService,
  token: string,
) {
  const order = await dataSource
    .getRepository(OrderEntity)
    .findOneBy({ publicToken: token });
  if (!order)
    throw new NotFoundException({
      code: 'ORDER_NOT_FOUND',
      message: 'Pesanan tidak ditemukan',
    });
  await restaurantService.getConfigEntity(order.tenantId);
  return order;
}

export async function lockOrder(
  manager: EntityManager,
  tenantId: string,
  id: string,
) {
  const order = await manager.getRepository(OrderEntity).findOne({
    where: { tenantId, id },
    lock: { mode: 'pessimistic_write' },
  });
  if (!order)
    throw new NotFoundException({
      code: 'ORDER_NOT_FOUND',
      message: 'Pesanan tidak ditemukan',
    });
  return order;
}

export async function lockPayment(
  manager: EntityManager,
  tenantId: string,
  orderId: string,
) {
  const payment = await manager.getRepository(PaymentEntity).findOne({
    where: { tenantId, orderId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!payment)
    throw new ServiceUnavailableException({
      code: 'PAYMENT_NOT_READY',
      message: 'Pembayaran belum siap',
    });
  return payment;
}

export async function setPaymentStatus(
  manager: EntityManager,
  payment: PaymentEntity,
  status: OrderPaymentStatus,
  actorKind: 'customer' | 'system' | 'staff',
  actorUserId: string | null,
  requestId: string | null,
  reason: string,
  fromStatus: OrderPaymentStatus | null = payment.status,
) {
  await manager.getRepository(PaymentStatusHistoryEntity).save({
    id: randomUUID(),
    tenantId: payment.tenantId,
    paymentId: payment.id,
    fromStatus,
    toStatus: status,
    actorKind,
    actorUserId,
    reason,
    requestId,
  });
}

export async function checkStaffIdempotency(
  manager: EntityManager,
  tenantId: string,
  resourceId: string,
  operation: string,
  key: string | undefined,
  input: unknown,
): Promise<Record<string, unknown> | null> {
  const idempotencyKey = validateKey(key);
  const hash = hashInput(input);
  const existing = await manager
    .getRepository(IdempotencyRecordEntity)
    .findOne({
      where: {
        tenantId,
        scopeType: 'order',
        scopeId: resourceId,
        operation,
        idempotencyKey,
      },
    });
  if (existing && existing.expiresAt.getTime() > Date.now()) {
    if (existing.requestHash !== hash) throw idempotencyReused();
    return existing.responseBody;
  }
  if (existing)
    await manager.getRepository(IdempotencyRecordEntity).remove(existing);
  await manager.getRepository(IdempotencyRecordEntity).save({
    id: randomUUID(),
    tenantId,
    scopeType: 'order',
    scopeId: resourceId,
    operation,
    idempotencyKey,
    requestHash: hash,
    resourceId,
    responseStatus: 200,
    responseBody: { resourceId },
    expiresAt: new Date(Date.now() + IDEMPOTENCY_RETENTION_MS),
  });
  return null;
}

export function validateKey(key: string | undefined) {
  if (
    !key ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      key,
    )
  )
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key harus berupa UUID v4',
    });
  return key;
}

export async function saveIdempotencyResponse(
  manager: EntityManager,
  tenantId: string,
  scopeId: string,
  operation: string,
  key: string | undefined,
  responseBody: Record<string, unknown>,
) {
  if (!key) return;
  const record = await manager.getRepository(IdempotencyRecordEntity).findOne({
    where: {
      tenantId,
      scopeType: 'order',
      scopeId,
      operation,
      idempotencyKey: key,
    },
  });
  if (record) {
    record.responseBody = responseBody;
    await manager.getRepository(IdempotencyRecordEntity).save(record);
  }
}

export function hashInput(input: unknown) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}
