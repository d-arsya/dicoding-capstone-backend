import { BadRequestException } from '@nestjs/common';
import { In, type EntityManager, type SelectQueryBuilder } from 'typeorm';
import { OrderStatus, type OrderEntity } from './entities/order.entity.js';
import { OrderItemOptionEntity } from './entities/order-item-option.entity.js';
import { OrderItemEntity } from './entities/order-item.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import { PaymentProofAttemptEntity } from './entities/payment-proof-attempt.entity.js';
import type { OrderListInput } from './order.schemas.js';
import type { ItemSnapshot } from './order-mappers.js';

export const IDEMPOTENCY_RETENTION_MS = 24 * 60 * 60 * 1000;

export async function loadItemSnapshots(
  manager: EntityManager,
  tenantId: string,
  orderId: string,
): Promise<ItemSnapshot[]> {
  const items = await manager.getRepository(OrderItemEntity).find({
    where: { tenantId, orderId },
    order: { sortOrder: 'ASC', id: 'ASC' },
  });
  const options = items.length
    ? await manager.getRepository(OrderItemOptionEntity).find({
        where: { tenantId, orderItemId: In(items.map((item) => item.id)) },
        order: { sortOrder: 'ASC', id: 'ASC' },
      })
    : [];
  const optionsByItem = new Map<string, OrderItemOptionEntity[]>();
  for (const option of options)
    optionsByItem.set(option.orderItemId, [
      ...(optionsByItem.get(option.orderItemId) ?? []),
      option,
    ]);
  return items.map((item) => ({
    id: item.id,
    menuItemId: item.menuItemId,
    menuName: item.menuNameSnapshot,
    unitPrice: item.unitPrice,
    optionPriceDelta: item.optionPriceDelta,
    quantity: item.quantity,
    lineTotal: item.lineTotal,
    note: item.note,
    options: (optionsByItem.get(item.id) ?? []).map((option) => ({
      id: option.id,
      groupName: option.groupNameSnapshot,
      choiceName: option.choiceNameSnapshot,
      priceDelta: option.priceDelta,
      optionGroupId: option.optionGroupId,
      optionChoiceId: option.optionChoiceId,
    })),
    inventoryRequirements: [],
    inventoryRevision: null,
    inventoryTracked: item.inventoryTracked,
  }));
}

export async function publicProofAttempts(
  manager: EntityManager,
  tenantId: string,
  orderId: string,
) {
  const payment = await manager
    .getRepository(PaymentEntity)
    .findOne({ where: { tenantId, orderId } });
  if (!payment) return [];
  const attempts = await manager.getRepository(PaymentProofAttemptEntity).find({
    where: { tenantId, paymentId: payment.id },
    order: { attemptNumber: 'ASC' },
  });
  return attempts.map((attempt) => ({
    id: attempt.id,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    rejectionCode: attempt.rejectionCode,
    rejectionNote: attempt.rejectionNote,
    submittedAt: attempt.submittedAt.toISOString(),
  }));
}

export function applyOrderFilters(
  query: SelectQueryBuilder<OrderEntity>,
  input: OrderListInput,
) {
  if (input.queue) {
    if (input.status || input.paymentStatus) {
      throw new BadRequestException({
        code: 'ORDER_QUEUE_FILTER_CONFLICT',
        message: 'Filter antrean tidak dapat digabung dengan filter status',
      });
    }
    if (input.queue === 'payment') {
      query.andWhere('order.status = :paymentQueueStatus', {
        paymentQueueStatus: OrderStatus.PENDING_PAYMENT,
      });
    } else if (input.queue === 'fulfillment') {
      query.andWhere('order.status IN (:...fulfillmentStatuses)', {
        fulfillmentStatuses: [
          OrderStatus.PAID,
          OrderStatus.PROCESSING,
          OrderStatus.READY,
        ],
      });
    } else {
      query.andWhere('order.status NOT IN (:...terminalStatuses)', {
        terminalStatuses: [
          OrderStatus.EXPIRED,
          OrderStatus.VOIDED,
          OrderStatus.DELIVERED,
        ],
      });
    }
  }
  if (input.status)
    query.andWhere('order.status = :status', { status: input.status });
  if (input.paymentStatus)
    query.andWhere('order.payment_status = :paymentStatus', {
      paymentStatus: input.paymentStatus,
    });
  if (input.paymentMethod)
    query.andWhere('order.payment_method = :paymentMethod', {
      paymentMethod: input.paymentMethod,
    });
  if (input.tableId)
    query.andWhere('order.table_id = :tableId', { tableId: input.tableId });
}

export function validateIdempotencyKey(key: string | undefined): string {
  if (
    !key ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      key,
    )
  ) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key harus berupa UUID v4',
    });
  }
  return key;
}
