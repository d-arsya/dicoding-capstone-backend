import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { IngredientEntity } from './entities/ingredient.entity.js';
import { PurchaseItemEntity } from './entities/purchase-item.entity.js';
import { PurchaseEntity, PurchaseStatus } from './entities/purchase.entity.js';
import { StockBatchEntity } from './entities/stock-batch.entity.js';
import { StockLedgerEntryEntity } from './entities/stock-ledger-entry.entity.js';
import { audit } from './inventory-audit.js';
import {
  expiryInvalid,
  expiryRequired,
  idempotencyKeyReused,
  purchaseAlreadyReceived,
  purchaseCancelled,
  purchaseInvalid,
  purchaseNotEditable,
  purchaseNotFound,
} from './inventory-errors.js';
import { formatLocalDate, toPurchase } from './inventory-mappers.js';
import type {
  PurchaseCreateInput,
  PurchaseListInput,
  PurchaseReceiveInput,
  PurchaseUpdateInput,
} from './inventory.schemas.js';

const RECEIVE_MOVEMENT = 'purchase_received';

@Injectable()
export class PurchaseService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
    private readonly restaurantService: RestaurantService,
  ) {}

  async listPurchases(tenantId: string, input: PurchaseListInput) {
    const query = this.dataSource
      .getRepository(PurchaseEntity)
      .createQueryBuilder('purchase')
      .where('purchase.tenant_id = :tenantId', { tenantId });
    if (input.status)
      query.andWhere('purchase.status = :status', { status: input.status });
    if (input.purchasedFrom)
      query.andWhere('purchase.purchased_on >= :purchasedFrom', {
        purchasedFrom: input.purchasedFrom,
      });
    if (input.purchasedTo)
      query.andWhere('purchase.purchased_on <= :purchasedTo', {
        purchasedTo: input.purchasedTo,
      });
    const [purchases, total] = await query
      .orderBy('purchase.purchased_on', 'DESC')
      .addOrderBy('purchase.created_at', 'DESC')
      .addOrderBy('purchase.id', 'DESC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    return new PaginatedResult(
      await this.withPurchaseItems(tenantId, purchases),
      {
        page: input.page,
        limit: input.limit,
        total,
      },
    );
  }

  async getPurchase(tenantId: string, id: string) {
    const purchase = await this.dataSource
      .getRepository(PurchaseEntity)
      .findOneBy({ tenantId, id });
    if (!purchase) throw purchaseNotFound();
    return toPurchase(purchase, await this.purchaseItems(tenantId, id));
  }

  async createPurchase(
    actor: AuthenticatedUser,
    input: PurchaseCreateInput,
    requestId: string | null,
  ) {
    await this.validatePurchaseDates(actor.tenantId, input.purchasedOn);
    const purchase = await this.dataSource.transaction(async (manager) => {
      await this.validatePurchaseItems(manager, actor.tenantId, input.items);
      const created = manager.getRepository(PurchaseEntity).create({
        id: randomUUID(),
        tenantId: actor.tenantId,
        status: PurchaseStatus.DRAFT,
        purchasedOn: input.purchasedOn,
        supplierName: input.supplierName ?? null,
        referenceNumber: input.referenceNumber ?? null,
        note: input.note ?? null,
        createdBy: actor.id,
        receivedBy: null,
        receivedAt: null,
        recordedReceivedAt: null,
        cancelledBy: null,
        cancelledAt: null,
        receiveIdempotencyKey: null,
        receiveRequestHash: null,
      });
      await manager.getRepository(PurchaseEntity).save(created);
      await this.savePurchaseItems(
        manager,
        actor.tenantId,
        created.id,
        input.items,
      );
      await audit(
        this.authService,
        manager,
        actor,
        'purchase.created',
        created.id,
        requestId,
        { itemCount: input.items.length },
      );
      return created;
    });
    return this.getPurchase(actor.tenantId, purchase.id);
  }

  async updatePurchase(
    actor: AuthenticatedUser,
    id: string,
    input: PurchaseUpdateInput,
    requestId: string | null,
  ) {
    const purchase = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(PurchaseEntity);
      const locked = await repository.findOne({
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw purchaseNotFound();
      if (locked.status !== PurchaseStatus.DRAFT) throw purchaseNotEditable();
      if (input.purchasedOn)
        await this.validatePurchaseDates(actor.tenantId, input.purchasedOn);
      if (input.items)
        await this.validatePurchaseItems(manager, actor.tenantId, input.items);
      Object.assign(locked, {
        purchasedOn: input.purchasedOn ?? locked.purchasedOn,
        supplierName:
          input.supplierName === undefined
            ? locked.supplierName
            : input.supplierName,
        referenceNumber:
          input.referenceNumber === undefined
            ? locked.referenceNumber
            : input.referenceNumber,
        note: input.note === undefined ? locked.note : input.note,
      });
      await repository.save(locked);
      if (input.items) {
        await manager
          .getRepository(PurchaseItemEntity)
          .delete({ tenantId: actor.tenantId, purchaseId: id });
        await this.savePurchaseItems(manager, actor.tenantId, id, input.items);
      }
      await audit(
        this.authService,
        manager,
        actor,
        'purchase.updated',
        id,
        requestId,
        {
          fields: Object.keys(input),
        },
      );
      return locked;
    });
    return this.getPurchase(actor.tenantId, purchase.id);
  }

  async receivePurchase(
    actor: AuthenticatedUser,
    id: string,
    input: PurchaseReceiveInput,
    idempotencyKey: string | undefined,
    requestId: string | null,
  ) {
    const key = this.requireIdempotencyKey(idempotencyKey);
    const requestHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    return this.dataSource.transaction(async (manager) => {
      const purchase = await manager.getRepository(PurchaseEntity).findOne({
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!purchase) throw purchaseNotFound();
      if (purchase.status === PurchaseStatus.RECEIVED) {
        if (
          purchase.receiveIdempotencyKey === key &&
          purchase.receiveRequestHash === requestHash
        )
          return {
            data: toPurchase(
              purchase,
              await this.purchaseItems(actor.tenantId, id, manager),
            ),
            replay: true,
          };
        throw purchaseAlreadyReceived();
      }
      if (purchase.status === PurchaseStatus.CANCELLED)
        throw purchaseCancelled();
      if (
        purchase.receiveIdempotencyKey &&
        purchase.receiveIdempotencyKey !== key
      )
        throw idempotencyKeyReused();
      const receivedAt = new Date(input.receivedAt);
      await this.validateReceiveDate(
        actor.tenantId,
        purchase.purchasedOn,
        receivedAt,
      );
      const items = await this.purchaseItems(actor.tenantId, id, manager);
      if (!items.length) throw purchaseInvalid();
      await this.validateReceiveItems(
        manager,
        actor.tenantId,
        items,
        receivedAt,
      );
      for (const item of items) {
        const batch = manager.getRepository(StockBatchEntity).create({
          id: randomUUID(),
          tenantId: actor.tenantId,
          ingredientId: item.ingredientId,
          purchaseItemId: item.id,
          originalQuantity: item.quantity,
          remainingQuantity: item.quantity,
          originalCost: item.totalCost,
          remainingCost: item.totalCost,
          expiresOn: item.expiresOn,
          receivedAt,
        });
        await manager.getRepository(StockBatchEntity).save(batch);
        await manager.getRepository(StockLedgerEntryEntity).save({
          id: randomUUID(),
          tenantId: actor.tenantId,
          ingredientId: item.ingredientId,
          batchId: batch.id,
          movementType: RECEIVE_MOVEMENT,
          quantityDelta: item.quantity,
          costDelta: item.totalCost,
          sourceType: 'purchase',
          sourceId: purchase.id,
          actorUserId: actor.id,
          requestId,
          effectiveAt: receivedAt,
        });
      }
      purchase.status = PurchaseStatus.RECEIVED;
      purchase.receivedBy = actor.id;
      purchase.receivedAt = receivedAt;
      purchase.recordedReceivedAt = new Date();
      purchase.receiveIdempotencyKey = key;
      purchase.receiveRequestHash = requestHash;
      await manager.getRepository(PurchaseEntity).save(purchase);
      await audit(
        this.authService,
        manager,
        actor,
        'purchase.received',
        id,
        requestId,
        {
          itemCount: items.length,
        },
      );
      return { data: toPurchase(purchase, items), replay: false };
    });
  }

  async cancelPurchase(
    actor: AuthenticatedUser,
    id: string,
    requestId: string | null,
  ) {
    const purchase = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(PurchaseEntity);
      const locked = await repository.findOne({
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw purchaseNotFound();
      if (locked.status === PurchaseStatus.RECEIVED)
        throw purchaseAlreadyReceived();
      if (locked.status === PurchaseStatus.CANCELLED) return locked;
      locked.status = PurchaseStatus.CANCELLED;
      locked.cancelledBy = actor.id;
      locked.cancelledAt = new Date();
      await repository.save(locked);
      await audit(
        this.authService,
        manager,
        actor,
        'purchase.cancelled',
        id,
        requestId,
        {},
      );
      return locked;
    });
    return this.getPurchase(actor.tenantId, purchase.id);
  }

  private async validatePurchaseItems(
    manager: EntityManager,
    tenantId: string,
    items: PurchaseCreateInput['items'],
  ) {
    const ingredientIds = [...new Set(items.map((item) => item.ingredientId))];
    const ingredients = await manager
      .getRepository(IngredientEntity)
      .find({ where: { tenantId, id: In(ingredientIds) } });
    if (
      ingredients.length !== ingredientIds.length ||
      ingredients.some((ingredient) => !ingredient.isActive)
    )
      throw purchaseInvalid();
  }

  private async validateReceiveItems(
    manager: EntityManager,
    tenantId: string,
    items: PurchaseItemEntity[],
    receivedAt: Date,
  ) {
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const receivedDate = formatLocalDate(receivedAt, config.timezone);
    const ingredients = await manager.getRepository(IngredientEntity).find({
      where: {
        tenantId,
        id: In([...new Set(items.map((item) => item.ingredientId))]),
      },
    });
    const byId = new Map(
      ingredients.map((ingredient) => [ingredient.id, ingredient]),
    );
    for (const item of items) {
      const ingredient = byId.get(item.ingredientId);
      if (!ingredient || !ingredient.isActive) throw purchaseInvalid();
      if (ingredient.requiresExpiry && !item.expiresOn) throw expiryRequired();
      if (item.expiresOn && item.expiresOn < receivedDate)
        throw expiryInvalid();
    }
  }

  private async savePurchaseItems(
    manager: EntityManager,
    tenantId: string,
    purchaseId: string,
    items: PurchaseCreateInput['items'],
  ) {
    const ingredients = await manager.getRepository(IngredientEntity).find({
      where: {
        tenantId,
        id: In([...new Set(items.map((item) => item.ingredientId))]),
      },
    });
    const byId = new Map(
      ingredients.map((ingredient) => [ingredient.id, ingredient]),
    );
    await manager.getRepository(PurchaseItemEntity).save(
      items.map((item) => {
        const ingredient = byId.get(item.ingredientId)!;
        return manager.getRepository(PurchaseItemEntity).create({
          id: randomUUID(),
          tenantId,
          purchaseId,
          ingredientId: item.ingredientId,
          ingredientNameSnapshot: ingredient.name,
          baseUnitSnapshot: ingredient.baseUnit,
          quantity: item.quantity,
          totalCost: item.totalCost,
          expiresOn: item.expiresOn ?? null,
        });
      }),
    );
  }

  private async purchaseItems(
    tenantId: string,
    id: string,
    manager = this.dataSource.manager,
  ) {
    return manager.getRepository(PurchaseItemEntity).find({
      where: { tenantId, purchaseId: id },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  private async withPurchaseItems(
    tenantId: string,
    purchases: PurchaseEntity[],
  ) {
    if (!purchases.length) return [];
    const items = await this.dataSource.getRepository(PurchaseItemEntity).find({
      where: {
        tenantId,
        purchaseId: In(purchases.map((purchase) => purchase.id)),
      },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const byPurchase = new Map<string, PurchaseItemEntity[]>();
    for (const item of items)
      byPurchase.set(item.purchaseId, [
        ...(byPurchase.get(item.purchaseId) ?? []),
        item,
      ]);
    return purchases.map((purchase) =>
      toPurchase(purchase, byPurchase.get(purchase.id) ?? []),
    );
  }

  private async validatePurchaseDates(tenantId: string, purchasedOn: string) {
    const config = await this.restaurantService.getConfigEntity(tenantId);
    if (purchasedOn > formatLocalDate(new Date(), config.timezone))
      throw new BadRequestException({
        code: 'PURCHASE_DATE_INVALID',
        message: 'Tanggal pembelian tidak boleh di masa depan',
      });
  }

  private async validateReceiveDate(
    tenantId: string,
    purchasedOn: string,
    receivedAt: Date,
  ) {
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const today = formatLocalDate(new Date(), config.timezone);
    const receivedDate = formatLocalDate(receivedAt, config.timezone);
    if (receivedDate > today || receivedDate < purchasedOn)
      throw new BadRequestException({
        code: 'PURCHASE_DATE_INVALID',
        message:
          'Tanggal penerimaan harus antara tanggal pembelian dan hari ini',
      });
  }

  private requireIdempotencyKey(key: string | undefined) {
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
}
