import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import { UserEntity } from '../auth/entities/user.entity.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import { CashierShiftEntity } from './entities/cashier-shift.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import {
  OrderPaymentMethod,
  OrderPaymentStatus,
} from './entities/order.entity.js';
import type {
  CloseShiftInput,
  OpenShiftInput,
} from './cashier-operations.schemas.js';

const IDEMPOTENCY_RETENTION_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class CashierShiftService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
  ) {}

  async current(user: AuthenticatedUser) {
    const shift = await this.dataSource
      .getRepository(CashierShiftEntity)
      .findOne({
        where: { tenantId: user.tenantId, closedAt: IsNull() },
        order: { openedAt: 'DESC' },
      });
    return {
      shift: shift
        ? await this.toSummary(this.dataSource.manager, shift)
        : null,
    };
  }

  async requireOpen(manager: EntityManager, tenantId: string) {
    const shift = await manager.getRepository(CashierShiftEntity).findOne({
      where: { tenantId, closedAt: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    if (!shift)
      throw new ConflictException({
        code: 'SHIFT_REQUIRED',
        message: 'An open cashier shift is required',
      });
    return shift;
  }

  async open(
    user: AuthenticatedUser,
    input: OpenShiftInput,
    key: string | undefined,
    requestId: string | null,
  ) {
    return this.dataSource.transaction(async (manager) => {
      await manager.getRepository(RestaurantConfigEntity).findOneOrFail({
        where: { id: user.tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      const replay = await this.replay(
        manager,
        user.tenantId,
        'user',
        user.id,
        'cashier.shift.open',
        key,
        input,
      );
      if (replay) return { data: replay, replay: true };
      const current = await manager.getRepository(CashierShiftEntity).findOne({
        where: { tenantId: user.tenantId, closedAt: IsNull() },
      });
      if (current)
        throw new ConflictException({
          code: 'SHIFT_ALREADY_OPEN',
          message: 'A cashier shift is already open',
        });
      const shift = manager.getRepository(CashierShiftEntity).create({
        id: randomUUID(),
        tenantId: user.tenantId,
        openedBy: user.id,
        closedBy: null,
        openedAt: new Date(),
        closedAt: null,
        openingCash: input.openingCash,
        countedCash: null,
        cashSales: null,
        qrisSales: null,
        transactionCount: null,
        expectedCash: null,
        variance: null,
      });
      try {
        await manager.getRepository(CashierShiftEntity).save(shift);
      } catch (error) {
        if ((error as { code?: string }).code === '23505')
          throw new ConflictException({
            code: 'SHIFT_ALREADY_OPEN',
            message: 'A cashier shift is already open',
          });
        throw error;
      }
      await this.authService.writeAudit(manager, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'cashier_shift.opened',
        targetType: 'cashier_shift',
        targetId: shift.id,
        requestId,
        metadata: { openingCash: input.openingCash },
      });
      const result = await this.toSummary(manager, shift);
      await this.saveReplay(
        manager,
        user.tenantId,
        'user',
        user.id,
        'cashier.shift.open',
        key!,
        input,
        result,
      );
      return result;
    });
  }

  async close(
    user: AuthenticatedUser,
    id: string,
    input: CloseShiftInput,
    key: string | undefined,
    requestId: string | null,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const shift = await manager.getRepository(CashierShiftEntity).findOne({
        where: { tenantId: user.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!shift)
        throw new NotFoundException({
          code: 'SHIFT_NOT_FOUND',
          message: 'Cashier shift not found',
        });
      const replay = await this.replay(
        manager,
        user.tenantId,
        'shift',
        id,
        'cashier.shift.close',
        key,
        input,
      );
      if (replay) return { data: replay, replay: true };
      if (shift.closedAt)
        throw new ConflictException({
          code: 'SHIFT_ALREADY_CLOSED',
          message: 'Cashier shift is already closed',
        });
      const totals = await this.totals(manager, shift);
      shift.closedBy = user.id;
      shift.closedAt = new Date();
      shift.countedCash = input.countedCash;
      shift.cashSales = totals.cashSales;
      shift.qrisSales = totals.qrisSales;
      shift.transactionCount = totals.transactionCount;
      shift.expectedCash = shift.openingCash + totals.cashSales;
      shift.variance = input.countedCash - shift.expectedCash;
      await manager.getRepository(CashierShiftEntity).save(shift);
      await this.authService.writeAudit(manager, {
        tenantId: user.tenantId,
        actorUserId: user.id,
        action: 'cashier_shift.closed',
        targetType: 'cashier_shift',
        targetId: shift.id,
        requestId,
        metadata: {
          countedCash: input.countedCash,
          expectedCash: shift.expectedCash,
          variance: shift.variance,
        },
      });
      const result = await this.toSummary(manager, shift);
      await this.saveReplay(
        manager,
        user.tenantId,
        'shift',
        id,
        'cashier.shift.close',
        key!,
        input,
        result,
      );
      return result;
    });
  }

  private async totals(manager: EntityManager, shift: CashierShiftEntity) {
    const rows = (await manager
      .getRepository(PaymentEntity)
      .createQueryBuilder('payment')
      .select('payment.method', 'method')
      .addSelect('COALESCE(SUM(payment.amount), 0)', 'amount')
      .addSelect('COUNT(*)', 'count')
      .where('payment.tenant_id = :tenantId', { tenantId: shift.tenantId })
      .andWhere('payment.shift_id = :shiftId', { shiftId: shift.id })
      .andWhere('payment.status = :status', { status: OrderPaymentStatus.PAID })
      .groupBy('payment.method')
      .getRawMany()) as Array<{
      method: OrderPaymentMethod;
      amount: string;
      count: string;
    }>;
    let cashSales = 0;
    let qrisSales = 0;
    let transactionCount = 0;
    for (const row of rows) {
      const amount = Number(row.amount);
      if (!Number.isSafeInteger(amount))
        throw new Error('Shift total exceeds safe integer');
      if (row.method === OrderPaymentMethod.CASH) cashSales = amount;
      else qrisSales = amount;
      transactionCount += Number(row.count);
    }
    return { cashSales, qrisSales, transactionCount };
  }

  private async toSummary(manager: EntityManager, shift: CashierShiftEntity) {
    const totals = shift.closedAt
      ? {
          cashSales: shift.cashSales!,
          qrisSales: shift.qrisSales!,
          transactionCount: shift.transactionCount!,
        }
      : await this.totals(manager, shift);
    const users = await manager.getRepository(UserEntity).findBy({
      tenantId: shift.tenantId,
    });
    const byId = new Map(users.map((item) => [item.id, item.displayName]));
    const expectedCash = shift.closedAt
      ? shift.expectedCash!
      : shift.openingCash + totals.cashSales;
    return {
      id: shift.id,
      status: shift.closedAt ? 'closed' : 'open',
      openedBy: {
        id: shift.openedBy,
        displayName: byId.get(shift.openedBy) ?? 'Kasir',
      },
      closedBy: shift.closedBy
        ? {
            id: shift.closedBy,
            displayName: byId.get(shift.closedBy) ?? 'Kasir',
          }
        : null,
      openedAt: shift.openedAt.toISOString(),
      closedAt: shift.closedAt?.toISOString() ?? null,
      openingCash: shift.openingCash,
      cashSales: totals.cashSales,
      qrisSales: totals.qrisSales,
      totalSales: totals.cashSales + totals.qrisSales,
      transactionCount: totals.transactionCount,
      expectedCash,
      countedCash: shift.countedCash,
      variance: shift.variance,
    };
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
        message: 'Idempotency-Key must be a UUID v4',
      });
    return key;
  }

  private hash(input: unknown) {
    return createHash('sha256').update(JSON.stringify(input)).digest('hex');
  }

  private async replay(
    manager: EntityManager,
    tenantId: string,
    scopeType: 'user' | 'shift',
    scopeId: string,
    operation: string,
    key: string | undefined,
    input: unknown,
  ) {
    const idempotencyKey = this.validateKey(key);
    const existing = await manager
      .getRepository(IdempotencyRecordEntity)
      .findOneBy({ tenantId, scopeType, scopeId, operation, idempotencyKey });
    if (!existing) return null;
    if (existing.requestHash !== this.hash(input))
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'Idempotency key was used with a different request',
      });
    return existing.responseBody;
  }

  private async saveReplay(
    manager: EntityManager,
    tenantId: string,
    scopeType: 'user' | 'shift',
    scopeId: string,
    operation: string,
    key: string,
    input: unknown,
    responseBody: Record<string, unknown>,
  ) {
    await manager.getRepository(IdempotencyRecordEntity).save({
      id: randomUUID(),
      tenantId,
      scopeType,
      scopeId,
      operation,
      idempotencyKey: key,
      requestHash: this.hash(input),
      resourceId: null,
      responseStatus: 200,
      responseBody,
      expiresAt: new Date(Date.now() + IDEMPOTENCY_RETENTION_MS),
    });
  }
}
