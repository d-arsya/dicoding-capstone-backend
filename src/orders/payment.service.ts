import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CentrifugoClient } from '../integrations/centrifugo/centrifugo.client.js';
import { OutboxService } from '../integrations/outbox.service.js';
import { S3StorageClient } from '../integrations/s3/s3-storage.client.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { IngredientEntity } from '../inventory/entities/ingredient.entity.js';
import { InventoryShortageEntity } from '../inventory/entities/inventory-shortage.entity.js';
import { OrderItemIngredientSnapshotEntity } from '../inventory/entities/order-item-ingredient-snapshot.entity.js';
import { StockBatchEntity } from '../inventory/entities/stock-batch.entity.js';
import { StockConsumptionEntity } from '../inventory/entities/stock-consumption.entity.js';
import { StockLedgerEntryEntity } from '../inventory/entities/stock-ledger-entry.entity.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import {
  OrderEntity,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderSource,
  OrderStatus,
} from './entities/order.entity.js';
import { OrderItemEntity } from './entities/order-item.entity.js';
import {
  OrderHistoryActor,
  OrderStatusHistoryEntity,
} from './entities/order-status-history.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import {
  PaymentProofAttemptEntity,
  PaymentProofRejectionCode,
  PaymentProofStatus,
} from './entities/payment-proof-attempt.entity.js';
import { PaymentStatusHistoryEntity } from './entities/payment-status-history.entity.js';
import type {
  OrderTransitionInput,
  ProofAcceptInput,
  ProofConfirmInput,
  ProofRejectInput,
  ProofUploadInput,
} from './payment.schemas.js';
import { CashierShiftService } from './cashier-shift.service.js';

const PROOF_TTL_SECONDS = 300;
const MAX_PROOF_ATTEMPTS = 3;
const IDEMPOTENCY_RETENTION_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class PaymentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
    private readonly authService: AuthService,
    private readonly s3: S3StorageClient,
    private readonly centrifugo: CentrifugoClient,
    private readonly outbox: OutboxService,
    private readonly shifts: CashierShiftService,
  ) {}

  async createProofUpload(token: string, input: ProofUploadInput) {
    const order = await this.findPublicOrder(token);
    this.assertProofCanBeSubmitted(order);
    const extension =
      input.contentType === 'image/jpeg'
        ? 'jpg'
        : input.contentType.split('/')[1];
    const storageKey = `tenants/${order.tenantId}/payment-proofs/${order.id}/${randomBytes(16).toString('hex')}.${extension}`;
    try {
      const uploadUrl = await this.s3.createUploadUrl({
        key: storageKey,
        contentType: input.contentType,
        contentLength: input.contentLength,
        expiresInSeconds: PROOF_TTL_SECONDS,
      });
      const expiresAt = new Date(Date.now() + PROOF_TTL_SECONDS * 1000);
      return {
        uploadUrl,
        storageKey,
        requiredHeaders: { 'Content-Type': input.contentType },
        expiresAt: expiresAt.toISOString(),
      };
    } catch {
      throw this.s3Unavailable();
    }
  }

  async confirmProof(
    token: string,
    input: ProofConfirmInput,
    idempotencyKey: string | undefined,
    requestId: string | null,
  ) {
    const key = this.validateKey(idempotencyKey);
    const order = await this.findPublicOrder(token);
    this.assertProofCanBeSubmitted(order);
    if (
      !input.storageKey.startsWith(
        `tenants/${order.tenantId}/payment-proofs/${order.id}/`,
      )
    )
      throw this.proofInvalid();
    let verified: { contentType: string; contentLength: number; body: Buffer };
    try {
      verified = await this.s3.downloadVerifiedImage(input.storageKey, {
        allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
        maxBytes: 5 * 1024 * 1024,
      });
      const metadata = await sharp(verified.body).metadata();
      if (
        !metadata.width ||
        !metadata.height ||
        metadata.width > 4096 ||
        metadata.height > 4096
      )
        throw new Error('PIXEL_LIMIT');
    } catch {
      throw this.proofInvalid();
    }
    return this.dataSource.transaction(async (manager) => {
      const locked = await this.lockOrder(manager, order.tenantId, order.id);
      const existing = await manager
        .getRepository(IdempotencyRecordEntity)
        .findOne({
          where: {
            tenantId: locked.tenantId,
            scopeType: 'order',
            scopeId: locked.id,
            operation: 'public.payment-proof.confirm',
            idempotencyKey: key,
          },
        });
      if (existing && existing.expiresAt.getTime() > Date.now()) {
        if (
          existing.requestHash !== this.hash({ storageKey: input.storageKey })
        )
          throw this.idempotencyReused();
        return { data: existing.responseBody, replay: true };
      }
      this.assertProofCanBeSubmitted(locked);
      const payment = await this.lockPayment(
        manager,
        locked.tenantId,
        locked.id,
      );
      const attempts = await manager
        .getRepository(PaymentProofAttemptEntity)
        .count({
          where: { tenantId: locked.tenantId, paymentId: payment.id },
        });
      if (attempts >= MAX_PROOF_ATTEMPTS) throw this.proofAttemptLimit();
      const attempt = await manager
        .getRepository(PaymentProofAttemptEntity)
        .save({
          id: randomUUID(),
          tenantId: locked.tenantId,
          paymentId: payment.id,
          attemptNumber: attempts + 1,
          storageKey: input.storageKey,
          contentType: verified.contentType,
          contentLength: verified.contentLength,
          status: PaymentProofStatus.PENDING_VERIFICATION,
          rejectionCode: null,
          rejectionNote: null,
          reviewedBy: null,
          reviewedAt: null,
        });
      const previousPaymentStatus = payment.status;
      payment.status = OrderPaymentStatus.PENDING_VERIFICATION;
      await manager.getRepository(PaymentEntity).save(payment);
      await this.setPaymentStatus(
        manager,
        payment,
        OrderPaymentStatus.PENDING_VERIFICATION,
        'customer',
        null,
        requestId,
        'proof_submitted',
        previousPaymentStatus,
      );
      locked.paymentStatus = OrderPaymentStatus.PENDING_VERIFICATION;
      await manager.getRepository(OrderEntity).save(locked);
      await this.authService.writeAudit(manager, {
        tenantId: locked.tenantId,
        action: 'payment.proof_submitted',
        targetType: 'order',
        targetId: locked.id,
        requestId,
        metadata: { attemptNumber: attempt.attemptNumber },
      });
      await this.outbox.enqueueOrderEvent(manager, {
        tenantId: locked.tenantId,
        orderId: locked.id,
        eventType: 'payment.proof_submitted',
        updatedAt: locked.updatedAt,
      });
      const data = this.toProofResponse(attempt);
      await manager.getRepository(IdempotencyRecordEntity).save({
        id: randomUUID(),
        tenantId: locked.tenantId,
        scopeType: 'order',
        scopeId: locked.id,
        operation: 'public.payment-proof.confirm',
        idempotencyKey: key,
        requestHash: this.hash({ storageKey: input.storageKey }),
        resourceId: locked.id,
        responseStatus: 201,
        responseBody: data,
        expiresAt: new Date(Date.now() + IDEMPOTENCY_RETENTION_MS),
      });
      return { data, replay: false };
    });
  }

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

  async acceptProof(
    orderId: string,
    attemptId: string,
    input: ProofAcceptInput,
    user: AuthenticatedUser,
    key: string | undefined,
    requestId: string | null,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const operation = 'staff.payment-proof.accept';
      const order = await this.lockOrder(manager, user.tenantId, orderId);
      const replay = await this.checkStaffIdempotency(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        { attemptId, ...input },
      );
      if (replay) return { data: replay, replay: true };
      const payment = await this.lockPayment(manager, user.tenantId, orderId);
      const attempt = await manager
        .getRepository(PaymentProofAttemptEntity)
        .findOne({
          where: {
            tenantId: user.tenantId,
            id: attemptId,
            paymentId: payment.id,
          },
          lock: { mode: 'pessimistic_write' },
        });
      if (
        !attempt ||
        attempt.status !== PaymentProofStatus.PENDING_VERIFICATION
      )
        throw this.proofNotReviewable();
      if (order.paymentMethod !== OrderPaymentMethod.QRIS)
        throw this.paymentMethodMismatch();
      const shift = await this.shifts.requireOpen(manager, user.tenantId);
      const result = await this.consumeAndMarkPaid(
        manager,
        order,
        payment,
        user,
        requestId,
        input.externalReference ?? null,
        shift.id,
      );
      attempt.status = PaymentProofStatus.ACCEPTED;
      attempt.reviewedBy = user.id;
      attempt.reviewedAt = new Date();
      await manager.getRepository(PaymentProofAttemptEntity).save(attempt);
      await this.authService.writeAudit(manager, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'payment.proof_accepted',
        targetType: 'order',
        targetId: order.id,
        requestId,
        metadata: {
          attemptNumber: attempt.attemptNumber,
          externalVerificationConfirmed: true,
        },
      });
      await this.saveIdempotencyResponse(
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

  async rejectProof(
    orderId: string,
    attemptId: string,
    input: ProofRejectInput,
    user: AuthenticatedUser,
    key: string | undefined,
    requestId: string | null,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const operation = 'staff.payment-proof.reject';
      const order = await this.lockOrder(manager, user.tenantId, orderId);
      const replay = await this.checkStaffIdempotency(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        { attemptId, ...input },
      );
      if (replay) return { data: replay, replay: true };
      const payment = await this.lockPayment(manager, user.tenantId, orderId);
      const attempt = await manager
        .getRepository(PaymentProofAttemptEntity)
        .findOne({
          where: {
            tenantId: user.tenantId,
            id: attemptId,
            paymentId: payment.id,
          },
          lock: { mode: 'pessimistic_write' },
        });
      if (
        !attempt ||
        attempt.status !== PaymentProofStatus.PENDING_VERIFICATION
      )
        throw this.proofNotReviewable();
      attempt.status = PaymentProofStatus.REJECTED;
      attempt.rejectionCode = input.rejectionCode as PaymentProofRejectionCode;
      attempt.rejectionNote = input.rejectionNote ?? null;
      attempt.reviewedBy = user.id;
      attempt.reviewedAt = new Date();
      await manager.getRepository(PaymentProofAttemptEntity).save(attempt);
      const now = new Date();
      const terminal = attempt.attemptNumber >= MAX_PROOF_ATTEMPTS;
      const previousPaymentStatus = payment.status;
      if (terminal) {
        order.status = OrderStatus.EXPIRED;
        order.paymentStatus = OrderPaymentStatus.EXPIRED;
        payment.status = OrderPaymentStatus.EXPIRED;
      } else {
        order.paymentStatus = OrderPaymentStatus.REJECTED;
        order.expiresAt = new Date(
          now.getTime() +
            (await this.orderExpiryMinutes(user.tenantId)) * 60_000,
        );
        payment.status = OrderPaymentStatus.REJECTED;
      }
      await manager.getRepository(OrderEntity).save(order);
      await manager.getRepository(PaymentEntity).save(payment);
      if (terminal) {
        await manager.getRepository(OrderStatusHistoryEntity).save({
          id: randomUUID(),
          tenantId: user.tenantId,
          orderId: order.id,
          fromStatus: OrderStatus.PENDING_PAYMENT,
          toStatus: OrderStatus.EXPIRED,
          actorKind: OrderHistoryActor.STAFF,
          actorUserId: user.id,
          reason: 'payment_proof_attempt_limit',
          requestId,
        });
      }
      await this.setPaymentStatus(
        manager,
        payment,
        payment.status,
        'staff',
        user.id,
        requestId,
        input.rejectionCode,
        previousPaymentStatus,
      );
      await this.authService.writeAudit(manager, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'payment.proof_rejected',
        targetType: 'order',
        targetId: order.id,
        requestId,
        metadata: {
          attemptNumber: attempt.attemptNumber,
          rejectionCode: input.rejectionCode,
        },
      });
      await this.outbox.enqueueOrderEvent(manager, {
        tenantId: user.tenantId,
        orderId: order.id,
        eventType: terminal ? 'order.expired' : 'payment.proof_rejected',
        updatedAt: order.updatedAt,
      });
      const result = {
        orderId: order.id,
        status: order.status,
        paymentStatus: order.paymentStatus,
        attempt: this.toProofResponse(attempt),
      };
      await this.saveIdempotencyResponse(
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

  async accessProof(
    orderId: string,
    attemptId: string,
    user: AuthenticatedUser,
    requestId: string | null,
  ) {
    const attempt = await this.dataSource
      .getRepository(PaymentProofAttemptEntity)
      .findOne({ where: { tenantId: user.tenantId, id: attemptId } });
    if (!attempt) throw this.proofNotFound();
    const payment = await this.dataSource
      .getRepository(PaymentEntity)
      .findOneBy({
        tenantId: user.tenantId,
        id: attempt.paymentId,
        orderId,
      });
    if (!payment) throw this.proofNotFound();
    let url: string;
    try {
      url = await this.s3.createDownloadUrl({
        key: attempt.storageKey,
        expiresInSeconds: PROOF_TTL_SECONDS,
      });
    } catch {
      throw this.s3Unavailable();
    }
    await this.authService.writeAudit(this.dataSource.manager, {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action: 'payment.proof_accessed',
      targetType: 'payment_proof',
      targetId: attempt.id,
      requestId,
    });
    return {
      url,
      expiresAt: new Date(Date.now() + PROOF_TTL_SECONDS * 1000).toISOString(),
    };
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
      const order = await this.lockOrder(manager, user.tenantId, orderId);
      const replay = await this.checkStaffIdempotency(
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
      if (!allowed) throw this.invalidTransition();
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
      await this.saveIdempotencyResponse(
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
    const order = await this.findPublicOrder(token);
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
      const order = await this.lockOrder(manager, user.tenantId, orderId);
      const replay = await this.checkStaffIdempotency(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        { method, externalReference },
      );
      if (replay) return { data: replay, replay: true };
      const payment = await this.lockPayment(manager, user.tenantId, orderId);
      if (order.paymentMethod !== method) throw this.paymentMethodMismatch();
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
          await this.setPaymentStatus(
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
        throw this.orderExpired();
      }
      if (order.status !== OrderStatus.PENDING_PAYMENT)
        throw this.paymentAlreadySettled();
      if (
        (method === OrderPaymentMethod.CASH &&
          order.paymentStatus !== OrderPaymentStatus.PENDING_PAYMENT) ||
        (method === OrderPaymentMethod.QRIS &&
          order.paymentStatus !==
            (manualQris
              ? OrderPaymentStatus.PENDING_PAYMENT
              : OrderPaymentStatus.PENDING_VERIFICATION))
      )
        throw this.paymentNotPayable();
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
      await this.saveIdempotencyResponse(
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

  private async consumeAndMarkPaid(
    manager: EntityManager,
    order: OrderEntity,
    payment: PaymentEntity,
    user: AuthenticatedUser,
    requestId: string | null,
    externalReference: string | null,
    shiftId: string,
  ) {
    const hpp = await this.consumeInventory(manager, order, user, requestId);
    order.status = OrderStatus.PAID;
    order.paymentStatus = OrderPaymentStatus.PAID;
    order.actualHpp = hpp.actualHpp;
    order.hppComplete = hpp.complete;
    order.paidAt = new Date();
    order.paidBy = user.id;
    const previousPaymentStatus = payment.status;
    payment.status = OrderPaymentStatus.PAID;
    payment.verifiedBy = user.id;
    payment.verifiedAt = new Date();
    payment.externalVerificationConfirmed =
      payment.method === OrderPaymentMethod.QRIS;
    payment.externalReference = externalReference;
    payment.shiftId = shiftId;
    await manager.getRepository(OrderEntity).save(order);
    await manager.getRepository(PaymentEntity).save(payment);
    await this.setPaymentStatus(
      manager,
      payment,
      OrderPaymentStatus.PAID,
      'staff',
      user.id,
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
      actorKind: OrderHistoryActor.STAFF,
      actorUserId: user.id,
      reason: null,
      requestId,
    });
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

  private async consumeInventory(
    manager: EntityManager,
    order: OrderEntity,
    user: AuthenticatedUser,
    requestId: string | null,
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
    if (!config) throw this.restaurantNotReady();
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
          actorUserId: user.id,
          requestId,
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
    const total = [...hppByItem.values()].reduce(
      (sum, value) => sum + value,
      0n,
    );
    const complete =
      items.length > 0 &&
      items.every((item) => completeByItem.get(item.id) === true);
    return { actualHpp: Number(total), complete, shortageCount };
  }

  private async findPublicOrder(token: string) {
    const order = await this.dataSource
      .getRepository(OrderEntity)
      .findOneBy({ publicToken: token });
    if (!order)
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Pesanan tidak ditemukan',
      });
    await this.restaurantService.getConfigEntity(order.tenantId);
    return order;
  }

  private async lockOrder(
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

  private async lockPayment(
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

  private assertProofCanBeSubmitted(order: OrderEntity) {
    if (order.paymentMethod !== OrderPaymentMethod.QRIS)
      throw this.paymentMethodMismatch();
    if (
      order.status === OrderStatus.EXPIRED ||
      order.status !== OrderStatus.PENDING_PAYMENT
    )
      throw this.orderExpired();
    if (order.expiresAt.getTime() <= Date.now()) throw this.orderExpired();
    if (
      ![OrderPaymentStatus.PENDING_PROOF, OrderPaymentStatus.REJECTED].includes(
        order.paymentStatus,
      )
    )
      throw this.proofNotReviewable();
  }

  private async setPaymentStatus(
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

  private async checkStaffIdempotency(
    manager: EntityManager,
    tenantId: string,
    resourceId: string,
    operation: string,
    key: string | undefined,
    input: unknown,
  ): Promise<Record<string, unknown> | null> {
    const idempotencyKey = this.validateKey(key);
    const hash = this.hash(input);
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
      if (existing.requestHash !== hash) throw this.idempotencyReused();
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

  private validateKey(key: string | undefined) {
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

  private async saveIdempotencyResponse(
    manager: EntityManager,
    tenantId: string,
    scopeId: string,
    operation: string,
    key: string | undefined,
    responseBody: Record<string, unknown>,
  ) {
    if (!key) return;
    const record = await manager
      .getRepository(IdempotencyRecordEntity)
      .findOne({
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

  private hash(input: unknown) {
    return createHash('sha256').update(JSON.stringify(input)).digest('hex');
  }
  private toProofResponse(attempt: PaymentProofAttemptEntity) {
    return {
      id: attempt.id,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      rejectionCode: attempt.rejectionCode,
      rejectionNote: attempt.rejectionNote,
      submittedAt: attempt.submittedAt.toISOString(),
    };
  }
  private async orderExpiryMinutes(tenantId: string) {
    return (await this.restaurantService.getConfigEntity(tenantId))
      .orderExpiryMinutes;
  }

  private idempotencyReused() {
    return new ConflictException({
      code: 'IDEMPOTENCY_KEY_REUSED',
      message: 'Idempotency key sudah dipakai untuk permintaan lain',
    });
  }
  private paymentMethodMismatch() {
    return new ConflictException({
      code: 'PAYMENT_METHOD_MISMATCH',
      message: 'Metode pembayaran tidak sesuai untuk tindakan ini',
    });
  }
  private paymentAlreadySettled() {
    return new ConflictException({
      code: 'PAYMENT_ALREADY_SETTLED',
      message: 'Pembayaran sudah diselesaikan',
    });
  }
  private paymentNotPayable() {
    return new ConflictException({
      code: 'PAYMENT_NOT_PAYABLE',
      message: 'Pembayaran belum siap dikonfirmasi',
    });
  }
  private orderExpired() {
    return new ConflictException({
      code: 'ORDER_EXPIRED',
      message: 'Pesanan sudah kedaluwarsa',
    });
  }
  private proofAttemptLimit() {
    return new ConflictException({
      code: 'PAYMENT_PROOF_ATTEMPT_LIMIT',
      message: 'Batas unggah bukti pembayaran sudah tercapai',
    });
  }
  private proofNotReviewable() {
    return new ConflictException({
      code: 'PAYMENT_PROOF_NOT_REVIEWABLE',
      message: 'Bukti pembayaran tidak dapat ditinjau',
    });
  }
  private proofNotFound() {
    return new NotFoundException({
      code: 'PAYMENT_PROOF_NOT_FOUND',
      message: 'Bukti pembayaran tidak ditemukan',
    });
  }
  private proofInvalid() {
    return new ConflictException({
      code: 'PAYMENT_PROOF_INVALID',
      message: 'Bukti pembayaran tidak valid',
    });
  }
  private invalidTransition() {
    return new ConflictException({
      code: 'ORDER_STATUS_TRANSITION_INVALID',
      message: 'Perubahan status pesanan tidak valid',
    });
  }
  private restaurantNotReady() {
    return new ServiceUnavailableException({
      code: 'RESTAURANT_NOT_READY',
      message: 'Konfigurasi restoran belum siap',
    });
  }
  private s3Unavailable() {
    return new ServiceUnavailableException({
      code: 'S3_UNAVAILABLE',
      message: 'Penyimpanan file tidak tersedia',
    });
  }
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
