import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import { UserEntity } from '../auth/entities/user.entity.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { IdempotencyRecordEntity } from '../orders/entities/idempotency-record.entity.js';
import { IngredientEntity } from './entities/ingredient.entity.js';
import { InventoryShortageEntity } from './entities/inventory-shortage.entity.js';
import { StockBatchEntity } from './entities/stock-batch.entity.js';
import { StockLedgerEntryEntity } from './entities/stock-ledger-entry.entity.js';
import {
  StockOpnameLineEntity,
  StockOpnameReason,
} from './entities/stock-opname-line.entity.js';
import {
  StockOpnameEntity,
  StockOpnameScope,
  StockOpnameStatus,
} from './entities/stock-opname.entity.js';
import type {
  StockOpnameCountInput,
  StockOpnameCreateInput,
  StockOpnameLineUpdateInput,
  StockOpnameListInput,
  StockOpnameTransitionInput,
} from './stock-opname.schemas.js';

const IDEMPOTENCY_RETENTION_MS = 24 * 60 * 60 * 1000;
const LOSS_REASONS = new Set<StockOpnameReason>([
  StockOpnameReason.DAMAGED,
  StockOpnameReason.SHRINKAGE,
  StockOpnameReason.SPILLED,
  StockOpnameReason.EXPIRED,
]);

@Injectable()
export class StockOpnameService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
    private readonly restaurantService: RestaurantService,
  ) {}

  async list(tenantId: string, input: StockOpnameListInput) {
    const query = this.dataSource
      .getRepository(StockOpnameEntity)
      .createQueryBuilder('opname')
      .where('opname.tenant_id = :tenantId', { tenantId });
    if (input.status)
      query.andWhere('opname.status = :status', { status: input.status });
    if (input.from)
      query.andWhere('opname.started_at >= :from', {
        from: new Date(input.from),
      });
    if (input.to)
      query.andWhere('opname.started_at <= :to', { to: new Date(input.to) });
    const [rows, total] = await query
      .orderBy('opname.started_at', 'DESC')
      .addOrderBy('opname.id', 'DESC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    const data = await Promise.all(
      rows.map((row) => this.toResponse(this.dataSource.manager, row)),
    );
    return new PaginatedResult(data, {
      page: input.page,
      limit: input.limit,
      total,
    });
  }

  async get(tenantId: string, id: string) {
    const opname = await this.dataSource
      .getRepository(StockOpnameEntity)
      .findOneBy({ tenantId, id });
    if (!opname) throw this.notFound();
    return this.toResponse(this.dataSource.manager, opname);
  }

  async create(
    actor: AuthenticatedUser,
    input: StockOpnameCreateInput,
    requestId: string | null,
  ) {
    const config = await this.restaurantService.getConfigEntity(actor.tenantId);
    const today = formatLocalDate(new Date(), config.timezone);
    return this.dataSource.transaction(async (manager) => {
      await manager.getRepository(RestaurantConfigEntity).findOneOrFail({
        where: { id: actor.tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      const ingredientRepository = manager.getRepository(IngredientEntity);
      const ingredients =
        input.scope === 'full'
          ? await ingredientRepository.find({
              where: { tenantId: actor.tenantId, isActive: true },
              order: { name: 'ASC' },
            })
          : await ingredientRepository.find({
              where: {
                tenantId: actor.tenantId,
                id: In(input.ingredientIds!),
                isActive: true,
              },
            });
      if (!ingredients.length)
        throw new UnprocessableEntityException({
          code: 'STOCK_OPNAME_EMPTY',
          message: 'Tidak ada bahan aktif untuk dihitung',
        });
      if (
        input.scope === 'selected' &&
        ingredients.length !== input.ingredientIds!.length
      )
        throw new NotFoundException({
          code: 'STOCK_OPNAME_INGREDIENT_NOT_FOUND',
          message: 'Satu atau lebih bahan tidak ditemukan',
        });
      const now = new Date();
      const opname = manager.getRepository(StockOpnameEntity).create({
        id: randomUUID(),
        tenantId: actor.tenantId,
        status: StockOpnameStatus.COUNTING,
        scope: input.scope as StockOpnameScope,
        revision: 0,
        startedBy: actor.id,
        startedAt: now,
        postedBy: null,
        postedAt: null,
        cancelledBy: null,
        cancelledAt: null,
      });
      try {
        await manager.getRepository(StockOpnameEntity).save(opname);
      } catch (error) {
        if ((error as { code?: string }).code === '23505')
          throw new ConflictException({
            code: 'STOCK_OPNAME_ACTIVE',
            message: 'Stock opname lain sedang berlangsung',
          });
        throw error;
      }
      const quantities = await this.quantities(
        manager,
        actor.tenantId,
        ingredients.map((item) => item.id),
        today,
      );
      await manager.getRepository(StockOpnameLineEntity).save(
        ingredients.map((ingredient) => {
          const stock = quantities.get(ingredient.id) ?? {
            valid: 0,
            expired: 0,
          };
          return {
            id: randomUUID(),
            tenantId: actor.tenantId,
            stockOpnameId: opname.id,
            ingredientId: ingredient.id,
            ingredientNameSnapshot: ingredient.name,
            baseUnitSnapshot: ingredient.baseUnit,
            requiresExpirySnapshot: ingredient.requiresExpiry,
            initialValidQuantity: stock.valid,
            initialExpiredQuantity: stock.expired,
            countedAgainstQuantity: null,
            countedQuantity: null,
            variance: null,
            reason: null,
            note: null,
            gainTotalCost: null,
            gainExpiresOn: null,
            costDelta: null,
            countedAt: null,
          };
        }),
      );
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'stock_opname.started',
        targetType: 'stock_opname',
        targetId: opname.id,
        requestId,
        metadata: { scope: input.scope, ingredientCount: ingredients.length },
      });
      return this.toResponse(manager, opname);
    });
  }

  async count(
    actor: AuthenticatedUser,
    id: string,
    ingredientId: string,
    input: StockOpnameCountInput,
  ) {
    const config = await this.restaurantService.getConfigEntity(actor.tenantId);
    const today = formatLocalDate(new Date(), config.timezone);
    return this.dataSource.transaction(async (manager) => {
      const opname = await this.lockActive(
        manager,
        actor.tenantId,
        id,
        input.expectedRevision,
      );
      const line = await manager.getRepository(StockOpnameLineEntity).findOne({
        where: { tenantId: actor.tenantId, stockOpnameId: id, ingredientId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!line) throw this.lineNotFound();
      const stock = (
        await this.quantities(manager, actor.tenantId, [ingredientId], today)
      ).get(ingredientId) ?? { valid: 0, expired: 0 };
      const against = stock.valid + stock.expired;
      line.countedAgainstQuantity = against;
      line.countedQuantity = input.countedQuantity;
      line.variance = input.countedQuantity - against;
      line.reason = null;
      line.note = null;
      line.gainTotalCost = null;
      line.gainExpiresOn = null;
      line.costDelta = null;
      line.countedAt = new Date();
      await manager.getRepository(StockOpnameLineEntity).save(line);
      opname.revision += 1;
      await manager.getRepository(StockOpnameEntity).save(opname);
      return this.toResponse(manager, opname);
    });
  }

  async updateLine(
    actor: AuthenticatedUser,
    id: string,
    ingredientId: string,
    input: StockOpnameLineUpdateInput,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const opname = await this.lockActive(
        manager,
        actor.tenantId,
        id,
        input.expectedRevision,
      );
      const line = await manager.getRepository(StockOpnameLineEntity).findOne({
        where: { tenantId: actor.tenantId, stockOpnameId: id, ingredientId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!line) throw this.lineNotFound();
      if (line.countedQuantity === null || line.variance === null)
        throw new UnprocessableEntityException({
          code: 'STOCK_OPNAME_LINE_NOT_COUNTED',
          message:
            'Hitung bahan terlebih dahulu sebelum mengisi detail penyesuaian',
        });
      if (line.variance < 0) {
        if ('reason' in input)
          line.reason = input.reason as StockOpnameReason | null;
        line.gainTotalCost = null;
        line.gainExpiresOn = null;
      } else if (line.variance > 0) {
        line.reason = StockOpnameReason.COUNT_CORRECTION;
        if ('gainTotalCost' in input)
          line.gainTotalCost = input.gainTotalCost ?? null;
        if ('gainExpiresOn' in input)
          line.gainExpiresOn = input.gainExpiresOn ?? null;
      } else {
        line.reason = null;
        line.gainTotalCost = null;
        line.gainExpiresOn = null;
      }
      if ('note' in input) line.note = input.note ?? null;
      await manager.getRepository(StockOpnameLineEntity).save(line);
      opname.revision += 1;
      await manager.getRepository(StockOpnameEntity).save(opname);
      return this.toResponse(manager, opname);
    });
  }

  async post(
    actor: AuthenticatedUser,
    id: string,
    input: StockOpnameTransitionInput,
    key: string | undefined,
    requestId: string | null,
  ) {
    const config = await this.restaurantService.getConfigEntity(actor.tenantId);
    const today = formatLocalDate(new Date(), config.timezone);
    return this.dataSource.transaction(async (manager) => {
      const opname = await manager.getRepository(StockOpnameEntity).findOne({
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!opname) throw this.notFound();
      const replay = await this.replay(manager, actor.tenantId, id, key, input);
      if (replay) return { data: replay, replay: true as const };
      this.assertCounting(opname);
      this.assertRevision(opname, input.expectedRevision);
      const lines = await manager
        .getRepository(StockOpnameLineEntity)
        .createQueryBuilder('line')
        .where('line.tenant_id = :tenantId', { tenantId: actor.tenantId })
        .andWhere('line.stock_opname_id = :id', { id })
        .orderBy('line.ingredient_name_snapshot', 'ASC')
        .setLock('pessimistic_write')
        .getMany();
      this.validatePost(lines, today);
      const postedAt = new Date();
      for (const line of lines) {
        if (line.variance! < 0)
          line.costDelta = await this.applyLoss(
            manager,
            actor,
            opname,
            line,
            today,
            postedAt,
            requestId,
          );
        else if (line.variance! > 0)
          line.costDelta = await this.applyGain(
            manager,
            actor,
            opname,
            line,
            postedAt,
            requestId,
          );
        else line.costDelta = 0;
        await manager.getRepository(StockOpnameLineEntity).save(line);
        await manager
          .getRepository(InventoryShortageEntity)
          .createQueryBuilder()
          .update()
          .set({
            resolvedAt: postedAt,
            resolvedByOpnameLineId: line.id,
          })
          .where('tenant_id = :tenantId', { tenantId: actor.tenantId })
          .andWhere('ingredient_id = :ingredientId', {
            ingredientId: line.ingredientId,
          })
          .andWhere('resolved_at IS NULL')
          .execute();
      }
      opname.status = StockOpnameStatus.POSTED;
      opname.postedBy = actor.id;
      opname.postedAt = postedAt;
      opname.revision += 1;
      await manager.getRepository(StockOpnameEntity).save(opname);
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'stock_opname.posted',
        targetType: 'stock_opname',
        targetId: id,
        requestId,
        metadata: {
          adjustedCount: lines.filter((line) => line.variance !== 0).length,
        },
      });
      const response = await this.toResponse(manager, opname);
      await this.saveReplay(manager, actor.tenantId, id, key!, input, response);
      return response;
    });
  }

  async cancel(
    actor: AuthenticatedUser,
    id: string,
    input: StockOpnameTransitionInput,
    requestId: string | null,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const opname = await this.lockActive(
        manager,
        actor.tenantId,
        id,
        input.expectedRevision,
      );
      opname.status = StockOpnameStatus.CANCELLED;
      opname.cancelledBy = actor.id;
      opname.cancelledAt = new Date();
      opname.revision += 1;
      await manager.getRepository(StockOpnameEntity).save(opname);
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'stock_opname.cancelled',
        targetType: 'stock_opname',
        targetId: id,
        requestId,
        metadata: {},
      });
      return this.toResponse(manager, opname);
    });
  }

  private async applyLoss(
    manager: EntityManager,
    actor: AuthenticatedUser,
    opname: StockOpnameEntity,
    line: StockOpnameLineEntity,
    today: string,
    effectiveAt: Date,
    requestId: string | null,
  ) {
    let remaining = BigInt(-line.variance!);
    let totalCost = 0n;
    const batches = await manager
      .getRepository(StockBatchEntity)
      .createQueryBuilder('batch')
      .where('batch.tenant_id = :tenantId', { tenantId: actor.tenantId })
      .andWhere('batch.ingredient_id = :ingredientId', {
        ingredientId: line.ingredientId,
      })
      .andWhere('batch.remaining_quantity > 0')
      .orderBy(
        'CASE WHEN batch.expires_on IS NOT NULL AND batch.expires_on < :today THEN 0 ELSE 1 END',
        'ASC',
      )
      .addOrderBy('batch.expires_on', 'ASC', 'NULLS LAST')
      .addOrderBy('batch.received_at', 'ASC')
      .addOrderBy('batch.id', 'ASC')
      .setParameter('today', today)
      .setLock('pessimistic_write')
      .getMany();
    for (const batch of batches) {
      if (remaining === 0n) break;
      const available = BigInt(batch.remainingQuantity);
      const quantity = available < remaining ? available : remaining;
      const availableCost = BigInt(batch.remainingCost);
      const cost =
        quantity === available
          ? availableCost
          : (availableCost * quantity + available / 2n) / available;
      batch.remainingQuantity = this.safeNumber(available - quantity);
      batch.remainingCost = this.safeNumber(availableCost - cost);
      await manager.getRepository(StockBatchEntity).save(batch);
      await manager.getRepository(StockLedgerEntryEntity).save({
        id: randomUUID(),
        tenantId: actor.tenantId,
        ingredientId: line.ingredientId,
        batchId: batch.id,
        movementType: 'opname_loss',
        quantityDelta: -this.safeNumber(quantity),
        costDelta: -this.safeNumber(cost),
        sourceType: 'stock_opname',
        sourceId: opname.id,
        actorUserId: actor.id,
        requestId,
        effectiveAt,
      });
      totalCost += cost;
      remaining -= quantity;
    }
    if (remaining > 0n)
      throw new ConflictException({
        code: 'OPNAME_STOCK_CHANGED',
        message: 'Stok berubah; hitung ulang bahan ini',
      });
    return -this.safeNumber(totalCost);
  }

  private async applyGain(
    manager: EntityManager,
    actor: AuthenticatedUser,
    opname: StockOpnameEntity,
    line: StockOpnameLineEntity,
    effectiveAt: Date,
    requestId: string | null,
  ) {
    const batch = manager.getRepository(StockBatchEntity).create({
      id: randomUUID(),
      tenantId: actor.tenantId,
      ingredientId: line.ingredientId,
      purchaseItemId: null,
      stockOpnameLineId: line.id,
      originalQuantity: line.variance!,
      remainingQuantity: line.variance!,
      originalCost: line.gainTotalCost!,
      remainingCost: line.gainTotalCost!,
      expiresOn: line.gainExpiresOn,
      receivedAt: effectiveAt,
    });
    await manager.getRepository(StockBatchEntity).save(batch);
    await manager.getRepository(StockLedgerEntryEntity).save({
      id: randomUUID(),
      tenantId: actor.tenantId,
      ingredientId: line.ingredientId,
      batchId: batch.id,
      movementType: 'opname_gain',
      quantityDelta: line.variance!,
      costDelta: line.gainTotalCost!,
      sourceType: 'stock_opname',
      sourceId: opname.id,
      actorUserId: actor.id,
      requestId,
      effectiveAt,
    });
    return line.gainTotalCost!;
  }

  private validatePost(lines: StockOpnameLineEntity[], today: string) {
    for (const line of lines) {
      if (line.countedQuantity === null || line.variance === null)
        throw new UnprocessableEntityException({
          code: 'STOCK_OPNAME_INCOMPLETE',
          message: 'Semua bahan harus dihitung sebelum diposting',
        });
      if (line.variance < 0 && (!line.reason || !LOSS_REASONS.has(line.reason)))
        throw new UnprocessableEntityException({
          code: 'STOCK_OPNAME_REASON_REQUIRED',
          message: `Alasan selisih kurang wajib diisi untuk ${line.ingredientNameSnapshot}`,
        });
      if (line.variance > 0) {
        if (!line.gainTotalCost)
          throw new UnprocessableEntityException({
            code: 'STOCK_OPNAME_GAIN_COST_REQUIRED',
            message: `Nilai selisih lebih wajib diisi untuk ${line.ingredientNameSnapshot}`,
          });
        if (line.requiresExpirySnapshot && !line.gainExpiresOn)
          throw new UnprocessableEntityException({
            code: 'STOCK_OPNAME_GAIN_EXPIRY_REQUIRED',
            message: `Tanggal kedaluwarsa wajib diisi untuk ${line.ingredientNameSnapshot}`,
          });
        if (line.gainExpiresOn && line.gainExpiresOn < today)
          throw new UnprocessableEntityException({
            code: 'STOCK_OPNAME_GAIN_EXPIRY_INVALID',
            message: `Tanggal kedaluwarsa sudah lewat untuk ${line.ingredientNameSnapshot}`,
          });
      }
    }
  }

  private async lockActive(
    manager: EntityManager,
    tenantId: string,
    id: string,
    expectedRevision: number,
  ) {
    const opname = await manager.getRepository(StockOpnameEntity).findOne({
      where: { tenantId, id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!opname) throw this.notFound();
    this.assertCounting(opname);
    this.assertRevision(opname, expectedRevision);
    return opname;
  }

  private assertCounting(opname: StockOpnameEntity) {
    if (opname.status !== StockOpnameStatus.COUNTING)
      throw new ConflictException({
        code: 'STOCK_OPNAME_IMMUTABLE',
        message:
          'Stock opname yang sudah diposting atau dibatalkan tidak dapat diubah',
      });
  }

  private assertRevision(opname: StockOpnameEntity, expectedRevision: number) {
    if (opname.revision !== expectedRevision)
      throw new ConflictException({
        code: 'STOCK_OPNAME_REVISION_CONFLICT',
        message: 'Stock opname sudah berubah; muat ulang data terbaru',
      });
  }

  private async quantities(
    manager: EntityManager,
    tenantId: string,
    ingredientIds: string[],
    today: string,
  ) {
    const result = new Map<string, { valid: number; expired: number }>();
    if (!ingredientIds.length) return result;
    const rows = (await manager
      .getRepository(StockBatchEntity)
      .createQueryBuilder('batch')
      .select('batch.ingredient_id', 'ingredientId')
      .addSelect(
        'COALESCE(SUM(CASE WHEN batch.expires_on IS NULL OR batch.expires_on >= :today THEN batch.remaining_quantity ELSE 0 END), 0)',
        'valid',
      )
      .addSelect(
        'COALESCE(SUM(CASE WHEN batch.expires_on < :today THEN batch.remaining_quantity ELSE 0 END), 0)',
        'expired',
      )
      .where('batch.tenant_id = :tenantId', { tenantId })
      .andWhere('batch.ingredient_id IN (:...ingredientIds)', { ingredientIds })
      .setParameter('today', today)
      .groupBy('batch.ingredient_id')
      .getRawMany()) as Array<{
      ingredientId: string;
      valid: string;
      expired: string;
    }>;
    for (const row of rows)
      result.set(row.ingredientId, {
        valid: this.safeNumber(BigInt(row.valid)),
        expired: this.safeNumber(BigInt(row.expired)),
      });
    return result;
  }

  private async toResponse(manager: EntityManager, opname: StockOpnameEntity) {
    const lines = await manager.getRepository(StockOpnameLineEntity).find({
      where: { tenantId: opname.tenantId, stockOpnameId: opname.id },
      order: { ingredientNameSnapshot: 'ASC' },
    });
    const users = await manager.getRepository(UserEntity).findBy({
      tenantId: opname.tenantId,
    });
    const names = new Map(users.map((user) => [user.id, user.displayName]));
    const actor = (id: string | null) =>
      id ? { id, displayName: names.get(id) ?? 'Staf' } : null;
    const costs = lines.map((line) => line.costDelta ?? 0);
    return {
      id: opname.id,
      status: opname.status,
      scope: opname.scope,
      revision: opname.revision,
      startedBy: actor(opname.startedBy)!,
      postedBy: actor(opname.postedBy),
      cancelledBy: actor(opname.cancelledBy),
      startedAt: opname.startedAt.toISOString(),
      postedAt: opname.postedAt?.toISOString() ?? null,
      cancelledAt: opname.cancelledAt?.toISOString() ?? null,
      totals: {
        ingredientCount: lines.length,
        countedCount: lines.filter((line) => line.countedQuantity !== null)
          .length,
        adjustedCount: lines.filter(
          (line) => line.variance !== null && line.variance !== 0,
        ).length,
        lossCost: -costs
          .filter((cost) => cost < 0)
          .reduce((sum, cost) => sum + cost, 0),
        gainCost: costs
          .filter((cost) => cost > 0)
          .reduce((sum, cost) => sum + cost, 0),
        netCostDelta: costs.reduce((sum, cost) => sum + cost, 0),
      },
      lines: lines.map((line) => ({
        id: line.id,
        ingredientId: line.ingredientId,
        ingredientName: line.ingredientNameSnapshot,
        baseUnit: line.baseUnitSnapshot,
        requiresExpiry: line.requiresExpirySnapshot,
        initialValidQuantity: line.initialValidQuantity,
        initialExpiredQuantity: line.initialExpiredQuantity,
        countedAgainstQuantity: line.countedAgainstQuantity,
        countedQuantity: line.countedQuantity,
        variance: line.variance,
        reason: line.reason,
        note: line.note,
        gainTotalCost: line.gainTotalCost,
        gainExpiresOn: line.gainExpiresOn,
        costDelta: line.costDelta,
        countedAt: line.countedAt?.toISOString() ?? null,
      })),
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
        message: 'Idempotency-Key harus berupa UUID v4',
      });
    return key;
  }

  private hash(input: unknown) {
    return createHash('sha256').update(JSON.stringify(input)).digest('hex');
  }

  private async replay(
    manager: EntityManager,
    tenantId: string,
    scopeId: string,
    key: string | undefined,
    input: StockOpnameTransitionInput,
  ) {
    const idempotencyKey = this.validateKey(key);
    const existing = await manager
      .getRepository(IdempotencyRecordEntity)
      .findOneBy({
        tenantId,
        scopeType: 'stock_opname',
        scopeId,
        operation: 'stock_opname.post',
        idempotencyKey,
      });
    if (!existing) return null;
    if (existing.requestHash !== this.hash(input))
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'Idempotency key sudah dipakai untuk permintaan lain',
      });
    return existing.responseBody;
  }

  private async saveReplay(
    manager: EntityManager,
    tenantId: string,
    scopeId: string,
    key: string,
    input: StockOpnameTransitionInput,
    responseBody: Record<string, unknown>,
  ) {
    await manager.getRepository(IdempotencyRecordEntity).save({
      id: randomUUID(),
      tenantId,
      scopeType: 'stock_opname',
      scopeId,
      operation: 'stock_opname.post',
      idempotencyKey: key,
      requestHash: this.hash(input),
      resourceId: null,
      responseStatus: 200,
      responseBody,
      expiresAt: new Date(Date.now() + IDEMPOTENCY_RETENTION_MS),
    });
  }

  private safeNumber(value: bigint) {
    const number = Number(value);
    if (!Number.isSafeInteger(number))
      throw new Error('Stock value exceeds safe integer');
    return number;
  }

  private notFound() {
    return new NotFoundException({
      code: 'STOCK_OPNAME_NOT_FOUND',
      message: 'Stock opname tidak ditemukan',
    });
  }

  private lineNotFound() {
    return new NotFoundException({
      code: 'STOCK_OPNAME_LINE_NOT_FOUND',
      message: 'Bahan stock opname tidak ditemukan',
    });
  }
}

function formatLocalDate(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
