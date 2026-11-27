import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import {
  UserRole,
  UserStatus,
  type AuthenticatedUser,
} from '../auth/auth.types.js';
import { UserEntity } from '../auth/entities/user.entity.js';
import bcrypt from 'bcrypt';
import { PaginatedResult } from '../common/api-response.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { RestaurantTableEntity } from '../tables/entities/restaurant-table.entity.js';
import { OutboxService } from '../integrations/outbox.service.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import {
  PaymentProofAttemptEntity,
  PaymentProofStatus,
} from './entities/payment-proof-attempt.entity.js';
import { PaymentStatusHistoryEntity } from './entities/payment-status-history.entity.js';
import { InventoryShortageEntity } from '../inventory/entities/inventory-shortage.entity.js';
import {
  OrderEntity,
  OrderPaymentStatus,
  OrderStatus,
} from './entities/order.entity.js';
import { OrderItemEntity } from './entities/order-item.entity.js';
import {
  OrderHistoryActor,
  OrderStatusHistoryEntity,
} from './entities/order-status-history.entity.js';
import type { OrderListInput } from './order.schemas.js';
import { CashierShiftService } from './cashier-shift.service.js';
import {
  actionPinSchema,
  type AdditionalOrderInput,
  type VoidOrderInput,
} from './cashier-operations.schemas.js';
import {
  orderNotFound,
  restaurantNotReady,
  tableNotFound,
} from './order-errors.js';
import {
  IDEMPOTENCY_RETENTION_MS,
  applyOrderFilters,
  loadItemSnapshots,
  publicProofAttempts,
  validateIdempotencyKey,
} from './order-helpers.js';
import { maskPhone, toOrderData } from './order-mappers.js';
import { OrdersService } from './orders.service.js';
import { PublicOrderService } from './public-order.service.js';

@Injectable()
export class CashierOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
    private readonly authService: AuthService,
    private readonly outbox: OutboxService,
    private readonly shifts: CashierShiftService,
    private readonly ordersService: OrdersService,
    private readonly publicOrderService: PublicOrderService,
  ) {}

  async createAdditionalOrder(
    actor: AuthenticatedUser,
    sourceOrderId: string,
    input: AdditionalOrderInput,
    idempotencyKey: string | undefined,
    requestId: string | null,
  ) {
    const source = await this.dataSource.getRepository(OrderEntity).findOneBy({
      tenantId: actor.tenantId,
      id: sourceOrderId,
    });
    if (!source) throw orderNotFound();
    const table = await this.dataSource
      .getRepository(RestaurantTableEntity)
      .findOneBy({
        tenantId: actor.tenantId,
        id: source.tableId,
        isActive: true,
      });
    if (!table) throw tableNotFound();
    const result = await this.publicOrderService.createPublicOrder(
      table.qrToken,
      {
        customerName: source.customerName ?? undefined,
        customerPhone: source.customerPhone,
        paymentMethod: input.paymentMethod,
        items: input.items,
      },
      idempotencyKey,
      requestId,
      { actor, sourceOrderId },
    );
    return {
      data: await this.getForCashier(actor, result.data.id, requestId),
      replay: result.replay,
    };
  }

  async listForCashier(
    actor: AuthenticatedUser,
    input: OrderListInput,
    requestId: string | null,
  ) {
    await this.ordersService.expireDueOrdersOutsideTransaction(
      actor.tenantId,
      requestId,
    );
    const repository = this.dataSource.getRepository(OrderEntity);
    const query = repository
      .createQueryBuilder('order')
      .where('order.tenant_id = :tenantId', { tenantId: actor.tenantId });
    applyOrderFilters(
      query,
      input.queue
        ? input
        : {
            ...input,
            status: input.status ?? OrderStatus.PENDING_PAYMENT,
          },
    );
    const [orders, total] = await query
      .orderBy('order.created_at', 'ASC')
      .addOrderBy('order.id', 'ASC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    const itemCounts = await this.itemCounts(
      actor.tenantId,
      orders.map((order) => order.id),
    );
    return new PaginatedResult(
      orders.map((order) => ({
        id: order.id,
        invoiceNumber: order.invoiceNumber,
        tableId: order.tableId,
        tableCode: order.tableCodeSnapshot,
        tableName: order.tableNameSnapshot,
        customerName: order.customerName,
        customerPhoneMasked: maskPhone(order.customerPhone),
        itemCount: itemCounts.get(order.id) ?? 0,
        grandTotal: order.grandTotal,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        expiresAt: order.expiresAt.toISOString(),
        createdAt: order.createdAt.toISOString(),
        source: order.source,
        sourceOrderId: order.sourceOrderId,
      })),
      { page: input.page, limit: input.limit, total },
    );
  }

  async getForCashier(
    actor: AuthenticatedUser,
    id: string,
    requestId: string | null,
  ) {
    await this.ordersService.expireDueOrdersOutsideTransaction(
      actor.tenantId,
      requestId,
      id,
    );
    const order = await this.dataSource
      .getRepository(OrderEntity)
      .findOneBy({ tenantId: actor.tenantId, id });
    if (!order) throw orderNotFound();
    const snapshots = await loadItemSnapshots(
      this.dataSource.manager,
      actor.tenantId,
      id,
    );
    const history = await this.dataSource
      .getRepository(OrderStatusHistoryEntity)
      .find({
        where: { tenantId: actor.tenantId, orderId: id },
        order: { createdAt: 'ASC', id: 'ASC' },
      });
    const payment = await this.dataSource
      .getRepository(PaymentEntity)
      .findOneBy({ tenantId: actor.tenantId, orderId: id });
    const paymentHistory = payment
      ? await this.dataSource.getRepository(PaymentStatusHistoryEntity).find({
          where: { tenantId: actor.tenantId, paymentId: payment.id },
          order: { createdAt: 'ASC', id: 'ASC' },
        })
      : [];
    const shortages = await this.dataSource
      .getRepository(InventoryShortageEntity)
      .find({
        where: { tenantId: actor.tenantId, orderId: id },
        order: { createdAt: 'ASC', id: 'ASC' },
      });
    const orderData = toOrderData(
      order,
      snapshots,
      null,
      payment,
      await publicProofAttempts(
        this.dataSource.manager,
        actor.tenantId,
        order.id,
      ),
    );
    const { trackingToken: _trackingToken, ...staffOrderData } = orderData;
    return {
      ...staffOrderData,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      paymentHistory: paymentHistory.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        actorKind: entry.actorKind,
        actorUserId: entry.actorUserId,
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
      shortages: shortages.map((shortage) => ({
        id: shortage.id,
        orderItemId: shortage.orderItemId,
        ingredientId: shortage.ingredientId,
        ingredientName: shortage.ingredientNameSnapshot,
        requiredQuantity: shortage.requiredQuantity,
        allocatedQuantity: shortage.allocatedQuantity,
        missingQuantity: shortage.missingQuantity,
        resolvedAt: shortage.resolvedAt?.toISOString() ?? null,
      })),
      history: history.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        actorKind: entry.actorKind,
        actorUserId: entry.actorUserId,
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  }

  async voidOrder(
    actor: AuthenticatedUser,
    id: string,
    input: VoidOrderInput,
    actionPin: string,
    idempotencyKey: string | undefined,
    requestId: string | null,
  ) {
    const key = validateIdempotencyKey(idempotencyKey);
    const parsedPin = actionPinSchema.safeParse(actionPin);
    const requestHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    if (!parsedPin.success) {
      await this.auditVoidAuthorizationFailure(actor, id, requestId);
      throw new BadRequestException({
        code: 'ACTION_PIN_INVALID',
        message: 'PIN harus terdiri dari 4 digit',
      });
    }
    const existing = await this.dataSource
      .getRepository(IdempotencyRecordEntity)
      .findOneBy({
        tenantId: actor.tenantId,
        scopeType: 'order',
        scopeId: id,
        operation: 'staff.order.void',
        idempotencyKey: key,
      });
    if (existing && existing.expiresAt.getTime() > Date.now()) {
      if (existing.requestHash !== requestHash)
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'Idempotency key sudah dipakai untuk permintaan lain',
        });
      return { data: existing.responseBody, replay: true };
    }
    const owner = await this.dataSource.getRepository(UserEntity).findOneBy({
      tenantId: actor.tenantId,
      role: UserRole.OWNER,
      status: UserStatus.ACTIVE,
    });
    if (!owner || !(await bcrypt.compare(parsedPin.data, owner.pinHash))) {
      await this.auditVoidAuthorizationFailure(actor, id, requestId);
      throw new ForbiddenException({
        code: owner ? 'OWNER_PIN_INVALID' : 'OWNER_AUTHORIZATION_UNAVAILABLE',
        message: owner
          ? 'Owner PIN is invalid'
          : 'Otorisasi Owner tidak tersedia',
      });
    }
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.getRepository(OrderEntity).findOne({
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw orderNotFound();
      const replay = await manager
        .getRepository(IdempotencyRecordEntity)
        .findOneBy({
          tenantId: actor.tenantId,
          scopeType: 'order',
          scopeId: id,
          operation: 'staff.order.void',
          idempotencyKey: key,
        });
      if (replay) {
        if (
          replay.expiresAt.getTime() > Date.now() &&
          replay.requestHash !== requestHash
        )
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'Idempotency key sudah dipakai untuk permintaan lain',
          });
        if (replay.expiresAt.getTime() > Date.now())
          return { data: replay.responseBody, replay: true };
        await manager.getRepository(IdempotencyRecordEntity).remove(replay);
      }
      await this.shifts.requireOpen(manager, actor.tenantId);
      if (order.status !== OrderStatus.PENDING_PAYMENT)
        throw new ConflictException({
          code: 'ORDER_NOT_VOIDABLE',
          message: 'Hanya pesanan yang belum dibayar yang dapat dibatalkan',
        });
      const activeOwner = await manager.getRepository(UserEntity).findOneBy({
        tenantId: actor.tenantId,
        id: owner.id,
        role: UserRole.OWNER,
        status: UserStatus.ACTIVE,
      });
      if (!activeOwner)
        throw new ConflictException({
          code: 'OWNER_AUTHORIZATION_UNAVAILABLE',
          message: 'Otorisasi Owner tidak tersedia',
        });
      const payment = await manager.getRepository(PaymentEntity).findOne({
        where: { tenantId: actor.tenantId, orderId: id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!payment) throw restaurantNotReady();
      const previousPaymentStatus = payment.status;
      order.status = OrderStatus.VOIDED;
      order.paymentStatus = OrderPaymentStatus.VOIDED;
      order.voidedAt = new Date();
      order.voidedBy = actor.id;
      order.voidAuthorizedBy = owner.id;
      order.voidReason = input.reason;
      payment.status = OrderPaymentStatus.VOIDED;
      await manager.getRepository(OrderEntity).save(order);
      await manager.getRepository(PaymentEntity).save(payment);
      await manager
        .getRepository(PaymentProofAttemptEntity)
        .createQueryBuilder()
        .update(PaymentProofAttemptEntity)
        .set({
          status: PaymentProofStatus.CANCELLED,
          reviewedBy: actor.id,
          reviewedAt: new Date(),
        })
        .where(
          'tenant_id = :tenantId AND payment_id = :paymentId AND status = :status',
          {
            tenantId: actor.tenantId,
            paymentId: payment.id,
            status: PaymentProofStatus.PENDING_VERIFICATION,
          },
        )
        .execute();
      await manager.getRepository(OrderStatusHistoryEntity).save({
        id: randomUUID(),
        tenantId: actor.tenantId,
        orderId: id,
        fromStatus: OrderStatus.PENDING_PAYMENT,
        toStatus: OrderStatus.VOIDED,
        actorKind: OrderHistoryActor.STAFF,
        actorUserId: actor.id,
        reason: input.reason,
        requestId,
      });
      await manager.getRepository(PaymentStatusHistoryEntity).save({
        id: randomUUID(),
        tenantId: actor.tenantId,
        paymentId: payment.id,
        fromStatus: previousPaymentStatus,
        toStatus: OrderPaymentStatus.VOIDED,
        actorKind: 'staff',
        actorUserId: actor.id,
        reason: 'order_voided',
        requestId,
      });
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'order.voided',
        targetType: 'order',
        targetId: id,
        requestId,
        metadata: { authorizedBy: owner.id, reason: input.reason },
      });
      await this.outbox.enqueueOrderEvent(manager, {
        tenantId: actor.tenantId,
        orderId: id,
        eventType: 'order.voided',
        updatedAt: order.updatedAt,
      });
      const result = {
        orderId: id,
        status: order.status,
        paymentStatus: order.paymentStatus,
        reason: input.reason,
      };
      await manager.getRepository(IdempotencyRecordEntity).save({
        id: randomUUID(),
        tenantId: actor.tenantId,
        scopeType: 'order',
        scopeId: id,
        operation: 'staff.order.void',
        idempotencyKey: key,
        requestHash,
        resourceId: id,
        responseStatus: 200,
        responseBody: result,
        expiresAt: new Date(Date.now() + IDEMPOTENCY_RETENTION_MS),
      });
      return result;
    });
  }

  private async auditVoidAuthorizationFailure(
    actor: AuthenticatedUser,
    orderId: string,
    requestId: string | null,
  ) {
    await this.authService.writeAudit(this.dataSource.manager, {
      tenantId: actor.tenantId,
      actorUserId: actor.id,
      action: 'order.void_authorization_failed',
      targetType: 'order',
      targetId: orderId,
      requestId,
    });
  }

  async receipt(actor: AuthenticatedUser, id: string) {
    const order = await this.dataSource.getRepository(OrderEntity).findOneBy({
      tenantId: actor.tenantId,
      id,
    });
    if (!order) throw orderNotFound();
    if (
      ![
        OrderStatus.PAID,
        OrderStatus.PROCESSING,
        OrderStatus.READY,
        OrderStatus.DELIVERED,
      ].includes(order.status) ||
      !order.paidAt
    )
      throw new ConflictException({
        code: 'RECEIPT_NOT_AVAILABLE',
        message: 'Struk hanya tersedia untuk pesanan yang sudah dibayar',
      });
    const config = await this.restaurantService.getConfigEntity(actor.tenantId);
    const items = (
      await loadItemSnapshots(this.dataSource.manager, actor.tenantId, id)
    ).map((item) => ({
      id: item.id,
      menuItemId: item.menuItemId,
      menuName: item.menuName,
      unitPrice: item.unitPrice,
      optionPriceDelta: item.optionPriceDelta,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
      note: item.note,
      options: item.options.map((option) => ({
        id: option.id,
        groupName: option.groupName,
        choiceName: option.choiceName,
        priceDelta: option.priceDelta,
      })),
    }));
    const cashier = order.paidBy
      ? await this.dataSource.getRepository(UserEntity).findOneBy({
          tenantId: actor.tenantId,
          id: order.paidBy,
        })
      : null;
    return {
      restaurantName: config.name,
      city: config.city,
      invoiceNumber: order.invoiceNumber,
      tableCode: order.tableCodeSnapshot,
      tableName: order.tableNameSnapshot,
      items,
      subtotal: order.subtotal,
      taxRateBps: order.taxRateBps,
      taxAmount: order.taxAmount,
      grandTotal: order.grandTotal,
      paymentMethod: order.paymentMethod,
      paidAt: order.paidAt.toISOString(),
      cashierName: cashier?.displayName ?? null,
    };
  }

  private async itemCounts(
    tenantId: string,
    ids: string[],
  ): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.dataSource
      .getRepository(OrderItemEntity)
      .createQueryBuilder('item')
      .select('item.order_id', 'orderId')
      .addSelect('COUNT(*)', 'count')
      .where('item.order_id IN (:...ids)', { ids })
      .andWhere('item.tenant_id = :tenantId', { tenantId })
      .groupBy('item.order_id')
      .getRawMany<{ orderId: string; count: string }>();
    return new Map(rows.map((row) => [row.orderId, Number(row.count)]));
  }
}
