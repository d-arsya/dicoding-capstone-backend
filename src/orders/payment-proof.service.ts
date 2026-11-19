import { Injectable } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { OutboxService } from '../integrations/outbox.service.js';
import { S3StorageClient } from '../integrations/s3/s3-storage.client.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import {
  OrderEntity,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
} from './entities/order.entity.js';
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
import type {
  ProofAcceptInput,
  ProofConfirmInput,
  ProofRejectInput,
  ProofUploadInput,
} from './payment.schemas.js';
import { CashierShiftService } from './cashier-shift.service.js';
import {
  idempotencyReused,
  orderExpired,
  paymentMethodMismatch,
  proofAttemptLimit,
  proofInvalid,
  proofNotFound,
  proofNotReviewable,
  s3Unavailable,
} from './payment-errors.js';
import {
  IDEMPOTENCY_RETENTION_MS,
  checkStaffIdempotency,
  findPublicOrder,
  hashInput,
  lockOrder,
  lockPayment,
  saveIdempotencyResponse,
  setPaymentStatus,
  validateKey,
} from './payment-helpers.js';
import { PaymentService } from './payment.service.js';

const PROOF_TTL_SECONDS = 300;
const MAX_PROOF_ATTEMPTS = 3;

@Injectable()
export class PaymentProofService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
    private readonly authService: AuthService,
    private readonly s3: S3StorageClient,
    private readonly outbox: OutboxService,
    private readonly shifts: CashierShiftService,
    private readonly paymentService: PaymentService,
  ) {}

  async createProofUpload(token: string, input: ProofUploadInput) {
    const order = await findPublicOrder(
      this.dataSource,
      this.restaurantService,
      token,
    );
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
      throw s3Unavailable();
    }
  }

  async confirmProof(
    token: string,
    input: ProofConfirmInput,
    idempotencyKey: string | undefined,
    requestId: string | null,
  ) {
    const key = validateKey(idempotencyKey);
    const order = await findPublicOrder(
      this.dataSource,
      this.restaurantService,
      token,
    );
    this.assertProofCanBeSubmitted(order);
    if (
      !input.storageKey.startsWith(
        `tenants/${order.tenantId}/payment-proofs/${order.id}/`,
      )
    )
      throw proofInvalid();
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
      throw proofInvalid();
    }
    return this.dataSource.transaction(async (manager) => {
      const locked = await lockOrder(manager, order.tenantId, order.id);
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
          existing.requestHash !== hashInput({ storageKey: input.storageKey })
        )
          throw idempotencyReused();
        return { data: existing.responseBody, replay: true };
      }
      this.assertProofCanBeSubmitted(locked);
      const payment = await lockPayment(manager, locked.tenantId, locked.id);
      const attempts = await manager
        .getRepository(PaymentProofAttemptEntity)
        .count({
          where: { tenantId: locked.tenantId, paymentId: payment.id },
        });
      if (attempts >= MAX_PROOF_ATTEMPTS) throw proofAttemptLimit();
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
      await setPaymentStatus(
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
        requestHash: hashInput({ storageKey: input.storageKey }),
        resourceId: locked.id,
        responseStatus: 201,
        responseBody: data,
        expiresAt: new Date(Date.now() + IDEMPOTENCY_RETENTION_MS),
      });
      return { data, replay: false };
    });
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
      const order = await lockOrder(manager, user.tenantId, orderId);
      const replay = await checkStaffIdempotency(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        { attemptId, ...input },
      );
      if (replay) return { data: replay, replay: true };
      const payment = await lockPayment(manager, user.tenantId, orderId);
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
        throw proofNotReviewable();
      if (order.paymentMethod !== OrderPaymentMethod.QRIS)
        throw paymentMethodMismatch();
      const shift = await this.shifts.requireOpen(manager, user.tenantId);
      const result = await this.paymentService.consumeAndMarkPaid(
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
      const order = await lockOrder(manager, user.tenantId, orderId);
      const replay = await checkStaffIdempotency(
        manager,
        user.tenantId,
        orderId,
        operation,
        key,
        { attemptId, ...input },
      );
      if (replay) return { data: replay, replay: true };
      const payment = await lockPayment(manager, user.tenantId, orderId);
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
        throw proofNotReviewable();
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
      await setPaymentStatus(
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

  async accessProof(
    orderId: string,
    attemptId: string,
    user: AuthenticatedUser,
    requestId: string | null,
  ) {
    const attempt = await this.dataSource
      .getRepository(PaymentProofAttemptEntity)
      .findOne({ where: { tenantId: user.tenantId, id: attemptId } });
    if (!attempt) throw proofNotFound();
    const payment = await this.dataSource
      .getRepository(PaymentEntity)
      .findOneBy({
        tenantId: user.tenantId,
        id: attempt.paymentId,
        orderId,
      });
    if (!payment) throw proofNotFound();
    let url: string;
    try {
      url = await this.s3.createDownloadUrl({
        key: attempt.storageKey,
        expiresInSeconds: PROOF_TTL_SECONDS,
      });
    } catch {
      throw s3Unavailable();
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

  private assertProofCanBeSubmitted(order: OrderEntity) {
    if (order.paymentMethod !== OrderPaymentMethod.QRIS)
      throw paymentMethodMismatch();
    if (
      order.status === OrderStatus.EXPIRED ||
      order.status !== OrderStatus.PENDING_PAYMENT
    )
      throw orderExpired();
    if (order.expiresAt.getTime() <= Date.now()) throw orderExpired();
    if (
      ![OrderPaymentStatus.PENDING_PROOF, OrderPaymentStatus.REJECTED].includes(
        order.paymentStatus,
      )
    )
      throw proofNotReviewable();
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
}
