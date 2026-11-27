import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CentrifugoClient } from '../integrations/centrifugo/centrifugo.client.js';
import { OutboxService } from '../integrations/outbox.service.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import {
  OrderEntity,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderSource,
  OrderStatus,
} from './entities/order.entity.js';
import {
  OrderHistoryActor,
  OrderStatusHistoryEntity,
} from './entities/order-status-history.entity.js';
import { CashierShiftEntity } from './entities/cashier-shift.entity.js';
import { PaymentEntity, PaymentProvider } from './entities/payment.entity.js';
import type {
  OrderTransitionInput,
  ProofAcceptInput,
} from './payment.schemas.js';
import { CashierShiftService } from './cashier-shift.service.js';
import {
  invalidTransition,
  orderExpired,
  paymentAlreadySettled,
  paymentMethodMismatch,
  paymentNotPayable,
} from './payment-errors.js';
import {
  checkStaffIdempotency,
  findPublicOrder,
  lockOrder,
  lockPayment,
  saveIdempotencyResponse,
  setPaymentStatus,
} from './payment-helpers.js';
import { consumeInventory } from './payment-inventory.js';

@Injectable()
export class PaymentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
    private readonly authService: AuthService,
    private readonly centrifugo: CentrifugoClient,
    private readonly outbox: OutboxService,
    private readonly shifts: CashierShiftService,
  ) {}

  async confirmCash(
    orderId: string,
    user: AuthenticatedUser,
    key: string | undefined,
    requestId: string | null,
  ) {
    return this.settle(
      orderId,
      OrderPaymentMethod.CASH,
      user,
      key,
      requestId,
      null,
    );
  }

  async confirmManualQris(
    orderId: string,
    input: ProofAcceptInput,
    user: AuthenticatedUser,
    key: string | undefined,
    requestId: string | null,
  ) {
    return this.settle(
      orderId,
      OrderPaymentMethod.QRIS,
      user,
      key,
      requestId,
      input.externalReference ?? null,
      true,
    );
  }

  async transition(
    orderId: string,
    input: OrderTransitionInput,
    user: AuthenticatedUser,
    key: string | undefined,
    requestId: string | null,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const operation = 'staff.order.transition';
      const order = await lockOrder(manager, user.tenantId, orderId);
      const replay = await checkStaffIdempotency(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        input,
      );
      if (replay) return { data: replay, replay: true };
      const allowed =
        (order.status === OrderStatus.PAID && input.status === 'processing') ||
        (order.status === OrderStatus.PROCESSING && input.status === 'ready') ||
        (order.status === OrderStatus.READY && input.status === 'delivered');
      if (!allowed) throw invalidTransition();
      const from = order.status;
      order.status = input.status as OrderStatus;
      await manager.getRepository(OrderEntity).save(order);
      await manager.getRepository(OrderStatusHistoryEntity).save({
        id: randomUUID(),
        tenantId: user.tenantId,
        orderId,
        fromStatus: from,
        toStatus: order.status,
        actorKind: OrderHistoryActor.STAFF,
        actorUserId: user.id,
        reason: null,
        requestId,
      });
      await this.authService.writeAudit(manager, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'order.status_changed',
        targetType: 'order',
        targetId: order.id,
        requestId,
        metadata: { from, to: order.status },
      });
      await this.outbox.enqueueOrderEvent(manager, {
        tenantId: user.tenantId,
        orderId,
        eventType: 'order.status_changed',
        updatedAt: order.updatedAt,
      });
      const result = { orderId, status: order.status };
      await saveIdempotencyResponse(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        result,
      );
      return result;
    });
  }

  async publicRealtime(token: string) {
    const order = await findPublicOrder(
      this.dataSource,
      this.restaurantService,
      token,
    );
    return this.realtime(
      order.id,
      `$tenant:${order.tenantId}:order:${order.id}`,
    );
  }

  async staffRealtime(user: AuthenticatedUser) {
    return this.realtime(user.id, `$tenant:${user.tenantId}:staff:orders`);
  }

  private async realtime(subject: string, channelSuffix: string) {
    try {
      const expiresAt = new Date(Date.now() + 300_000);
      return {
        url: this.centrifugo.publicUrl(),
        connectionToken: await this.centrifugo.createConnectionToken(subject),
        expiresAt: expiresAt.toISOString(),
        subscriptions: [
          {
            channel: channelSuffix,
            token: await this.centrifugo.createSubscriptionToken(
              subject,
              channelSuffix,
            ),
          },
        ],
      };
    } catch {
      throw new ServiceUnavailableException({
        code: 'REALTIME_UNAVAILABLE',
        message: 'Layanan realtime tidak tersedia',
      });
    }
  }

  private async settle(
    orderId: string,
    method: OrderPaymentMethod,
    user: AuthenticatedUser,
    key: string | undefined,
    requestId: string | null,
    externalReference: string | null,
    manualQris = false,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const operation =
        method === OrderPaymentMethod.CASH
          ? 'staff.payment.cash'
          : 'staff.payment.qris';
      const order = await lockOrder(manager, user.tenantId, orderId);
      const replay = await checkStaffIdempotency(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        { method, externalReference },
      );
      if (replay) return { data: replay, replay: true };
      const payment = await lockPayment(manager, user.tenantId, orderId);
      if (order.paymentMethod !== method) throw paymentMethodMismatch();
      if (
        manualQris &&
        (order.source !== OrderSource.CASHIER ||
          order.paymentStatus !== OrderPaymentStatus.PENDING_PAYMENT)
      )
        throw new ConflictException({
          code: 'MANUAL_QRIS_NOT_ALLOWED',
          message:
            'Manual QRIS confirmation is only available for cashier orders',
        });
      if (
        order.status === OrderStatus.EXPIRED ||
        order.expiresAt.getTime() <= Date.now()
      ) {
        if (order.status === OrderStatus.PENDING_PAYMENT) {
          const previousPaymentStatus = payment.status;
          order.status = OrderStatus.EXPIRED;
          order.paymentStatus = OrderPaymentStatus.EXPIRED;
          payment.status = OrderPaymentStatus.EXPIRED;
          await manager.getRepository(OrderEntity).save(order);
          await manager.getRepository(PaymentEntity).save(payment);
          await manager.getRepository(OrderStatusHistoryEntity).save({
            id: randomUUID(),
            tenantId: user.tenantId,
            orderId: order.id,
            fromStatus: OrderStatus.PENDING_PAYMENT,
            toStatus: OrderStatus.EXPIRED,
            actorKind: OrderHistoryActor.SYSTEM,
            actorUserId: null,
            reason: 'payment_timeout',
            requestId,
          });
          await setPaymentStatus(
            manager,
            payment,
            OrderPaymentStatus.EXPIRED,
            'system',
            null,
            requestId,
            'payment_timeout',
            previousPaymentStatus,
          );
          await this.outbox.enqueueOrderEvent(manager, {
            tenantId: user.tenantId,
            orderId: order.id,
            eventType: 'order.expired',
            updatedAt: order.updatedAt,
          });
        }
        throw orderExpired();
      }
      if (order.status !== OrderStatus.PENDING_PAYMENT)
        throw paymentAlreadySettled();
      if (
        (method === OrderPaymentMethod.CASH &&
          order.paymentStatus !== OrderPaymentStatus.PENDING_PAYMENT) ||
        (method === OrderPaymentMethod.QRIS &&
          order.paymentStatus !==
            (manualQris
              ? OrderPaymentStatus.PENDING_PAYMENT
              : OrderPaymentStatus.PENDING_VERIFICATION))
      )
        throw paymentNotPayable();
      const shift = await this.shifts.requireOpen(manager, user.tenantId);
      const result = await this.consumeAndMarkPaid(
        manager,
        order,
        payment,
        user,
        requestId,
        externalReference,
        shift.id,
      );
      await saveIdempotencyResponse(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        result,
      );
      return result;
    });
  }

  async consumeAndMarkPaid(
    manager: EntityManager,
    order: OrderEntity,
    payment: PaymentEntity,
    user: AuthenticatedUser | null,
    requestId: string | null,
    externalReference: string | null,
    shiftId: string | null,
  ) {
    const hpp = await consumeInventory(manager, order, user, requestId);
    order.status = OrderStatus.PAID;
    order.paymentStatus = OrderPaymentStatus.PAID;
    order.actualHpp = hpp.actualHpp;
    order.hppComplete = hpp.complete;
    order.paidAt = new Date();
    order.paidBy = user?.id ?? null;
    const previousPaymentStatus = payment.status;
    payment.status = OrderPaymentStatus.PAID;
    payment.verifiedBy = user?.id ?? null;
    payment.verifiedAt = new Date();
    payment.externalVerificationConfirmed =
      payment.method === OrderPaymentMethod.QRIS;
    payment.externalReference = externalReference;
    payment.shiftId = shiftId;
    await manager.getRepository(OrderEntity).save(order);
    await manager.getRepository(PaymentEntity).save(payment);
    await setPaymentStatus(
      manager,
      payment,
      OrderPaymentStatus.PAID,
      user ? 'staff' : 'system',
      user?.id ?? null,
      requestId,
      'paid',
      previousPaymentStatus,
    );
    await manager.getRepository(OrderStatusHistoryEntity).save({
      id: randomUUID(),
      tenantId: order.tenantId,
      orderId: order.id,
      fromStatus: OrderStatus.PENDING_PAYMENT,
      toStatus: OrderStatus.PAID,
      actorKind: user ? OrderHistoryActor.STAFF : OrderHistoryActor.SYSTEM,
      actorUserId: user?.id ?? null,
      reason: null,
      requestId,
    });
    if (user) {
      await this.authService.writeAudit(manager, {
        tenantId: order.tenantId,
        actorUserId: user.id,
        action: 'payment.paid',
        targetType: 'order',
        targetId: order.id,
        requestId,
        metadata: {
          paymentMethod: payment.method,
          hppComplete: hpp.complete,
          shortageCount: hpp.shortageCount,
        },
      });
    }
    await this.outbox.enqueueOrderEvent(manager, {
      tenantId: order.tenantId,
      orderId: order.id,
      eventType: 'order.paid',
      updatedAt: order.updatedAt,
    });
    return {
      orderId: order.id,
      status: order.status,
      paymentStatus: order.paymentStatus,
      actualHpp: order.actualHpp,
      hppComplete: order.hppComplete,
    };
  }

  async settleMidtransWebhook(
    orderId: string,
    transactionId: string,
    status: 'settlement' | 'capture' | 'expire',
    chargedAmount: number,
    requestId: string | null,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.getRepository(OrderEntity).findOne({
        where: { id: orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) return { handled: false, reason: 'order_not_found' };

      const payment = await manager.getRepository(PaymentEntity).findOne({
        where: { tenantId: order.tenantId, orderId: order.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!payment) return { handled: false, reason: 'payment_not_found' };

      if (
        payment.paymentProvider !== PaymentProvider.MIDTRANS ||
        payment.chargedAmount !== chargedAmount ||
        (payment.providerTransactionId !== null &&
          payment.providerTransactionId !== transactionId)
      ) {
        return { handled: false, reason: 'payment_mismatch' };
      }

      payment.providerTransactionId = transactionId;
      payment.providerStatus = status;

      if (status === 'settlement' || status === 'capture') {
        if (order.status === OrderStatus.PAID) {
          await manager.getRepository(PaymentEntity).save(payment);
          return { handled: true, alreadyPaid: true };
        }
        if (order.status !== OrderStatus.PENDING_PAYMENT) {
          await manager.getRepository(PaymentEntity).save(payment);
          return { handled: false, reason: `order_status_${order.status}` };
        }

        const openShift = await manager
          .getRepository(CashierShiftEntity)
          .findOne({
            where: { tenantId: order.tenantId, closedAt: IsNull() },
            order: { openedAt: 'DESC' },
          });

        const result = await this.consumeAndMarkPaid(
          manager,
          order,
          payment,
          null,
          requestId,
          transactionId,
          openShift?.id ?? null,
        );

        return { handled: true, result };
      } else if (status === 'expire') {
        if (order.status === OrderStatus.PENDING_PAYMENT) {
          const previousPaymentStatus = payment.status;
          order.status = OrderStatus.EXPIRED;
          order.paymentStatus = OrderPaymentStatus.EXPIRED;
          payment.status = OrderPaymentStatus.EXPIRED;
          await manager.getRepository(OrderEntity).save(order);
          await manager.getRepository(PaymentEntity).save(payment);
          await manager.getRepository(OrderStatusHistoryEntity).save({
            id: randomUUID(),
            tenantId: order.tenantId,
            orderId: order.id,
            fromStatus: OrderStatus.PENDING_PAYMENT,
            toStatus: OrderStatus.EXPIRED,
            actorKind: OrderHistoryActor.SYSTEM,
            actorUserId: null,
            reason: 'midtrans_expired',
            requestId,
          });
          await setPaymentStatus(
            manager,
            payment,
            OrderPaymentStatus.EXPIRED,
            'system',
            null,
            requestId,
            'midtrans_expired',
            previousPaymentStatus,
          );
          await this.outbox.enqueueOrderEvent(manager, {
            tenantId: order.tenantId,
            orderId: order.id,
            eventType: 'order.expired',
            updatedAt: order.updatedAt,
          });
        }
        return { handled: true, expired: true };
      }

      await manager.getRepository(PaymentEntity).save(payment);
      return { handled: true, status };
    });
  }
}
