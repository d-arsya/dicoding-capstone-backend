import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { MenuItemEntity } from '../catalog/entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from '../catalog/entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from '../catalog/entities/menu-option-group.entity.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { IngredientEntity } from './entities/ingredient.entity.js';
import { MenuRecipeComponentEntity } from './entities/menu-recipe-component.entity.js';
import { MenuRecipeEntity } from './entities/menu-recipe.entity.js';
import { MenuRecipeOptionAdjustmentEntity } from './entities/menu-recipe-option-adjustment.entity.js';
import { OrderItemIngredientSnapshotEntity } from './entities/order-item-ingredient-snapshot.entity.js';
import { PurchaseItemEntity } from './entities/purchase-item.entity.js';
import { PurchaseEntity, PurchaseStatus } from './entities/purchase.entity.js';
import { StockBatchEntity } from './entities/stock-batch.entity.js';
import { StockLedgerEntryEntity } from './entities/stock-ledger-entry.entity.js';
import type {
  IngredientCreateInput,
  IngredientListInput,
  IngredientUpdateInput,
  MenuRecipeInput,
  PurchaseCreateInput,
  PurchaseListInput,
  PurchaseReceiveInput,
  PurchaseUpdateInput,
  StockBatchListInput,
  StockLedgerListInput,
} from './inventory.schemas.js';
import { IngredientBaseUnit } from './entities/ingredient.entity.js';

export interface InventoryRequirement {
  ingredientId: string;
  ingredientName: string;
  baseUnit: IngredientBaseUnit;
  quantityPerUnit: number;
  totalQuantity: number;
}

interface MenuRequirementResult {
  tracked: boolean;
  revision: number | null;
  requirements: InventoryRequirement[];
}

const RECEIVE_MOVEMENT = 'purchase_received';

@Injectable()
export class InventoryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
    private readonly restaurantService: RestaurantService,
  ) {}

  async listIngredients(tenantId: string, input: IngredientListInput) {
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const today = formatLocalDate(new Date(), config.timezone);
    const query = this.dataSource
      .getRepository(IngredientEntity)
      .createQueryBuilder('ingredient')
      .where('ingredient.tenant_id = :tenantId', { tenantId });
    if (input.search)
      query.andWhere('ingredient.name ILIKE :search', {
        search: `%${input.search}%`,
      });
    if (input.baseUnit)
      query.andWhere('ingredient.base_unit = :baseUnit', {
        baseUnit: input.baseUnit,
      });
    if (input.isActive !== undefined)
      query.andWhere('ingredient.is_active = :isActive', {
        isActive: input.isActive,
      });
    query.orderBy('ingredient.name', 'ASC').addOrderBy('ingredient.id', 'ASC');
    const [ingredients, total] = input.stockStatus
      ? [await query.getMany(), 0]
      : await query
          .skip((input.page - 1) * input.limit)
          .take(input.limit)
          .getManyAndCount();
    const summaries = await this.stockSummaries(
      tenantId,
      ingredients.map((ingredient) => ingredient.id),
      today,
    );
    const allRows = ingredients.map((ingredient) => ({
      ...this.toIngredient(ingredient),
      stock:
        summaries.get(ingredient.id) ??
        this.emptyStock(ingredient.lowStockThreshold),
    }));
    const filtered = input.stockStatus
      ? allRows.filter((row) => row.stock.stockStatus === input.stockStatus)
      : allRows;
    const rows = input.stockStatus
      ? filtered.slice((input.page - 1) * input.limit, input.page * input.limit)
      : filtered;
    return new PaginatedResult(rows, {
      page: input.page,
      limit: input.limit,
      total: input.stockStatus ? filtered.length : total,
    });
  }

  async getIngredient(tenantId: string, id: string) {
    const ingredient = await this.dataSource
      .getRepository(IngredientEntity)
      .findOneBy({ tenantId, id });
    if (!ingredient) throw this.ingredientNotFound();
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const summaries = await this.stockSummaries(
      tenantId,
      [id],
      formatLocalDate(new Date(), config.timezone),
    );
    return {
      ...this.toIngredient(ingredient),
      stock: summaries.get(id) ?? this.emptyStock(ingredient.lowStockThreshold),
    };
  }

  async createIngredient(
    actor: AuthenticatedUser,
    input: IngredientCreateInput,
    requestId: string | null,
  ) {
    try {
      const ingredient = await this.dataSource.transaction(async (manager) => {
        const created = manager.getRepository(IngredientEntity).create({
          id: randomUUID(),
          tenantId: actor.tenantId,
          name: input.name,
          baseUnit: input.baseUnit as IngredientBaseUnit,
          requiresExpiry: input.requiresExpiry,
          lowStockThreshold: input.lowStockThreshold,
          isActive: true,
        });
        await manager.getRepository(IngredientEntity).save(created);
        await this.audit(
          manager,
          actor,
          'ingredient.created',
          created.id,
          requestId,
          { baseUnit: created.baseUnit },
        );
        return created;
      });
      return this.getIngredient(actor.tenantId, ingredient.id);
    } catch (error) {
      this.throwUnique(
        error,
        'INGREDIENT_NAME_EXISTS',
        'Ingredient name is already in use',
      );
      throw error;
    }
  }

  async updateIngredient(
    actor: AuthenticatedUser,
    id: string,
    input: IngredientUpdateInput,
    requestId: string | null,
  ) {
    try {
      await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(IngredientEntity);
        const ingredient = await repository.findOne({
          where: { tenantId: actor.tenantId, id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!ingredient) throw this.ingredientNotFound();
        if (input.isActive === false) {
          const baseCount = await manager
            .getRepository(MenuRecipeComponentEntity)
            .count({ where: { tenantId: actor.tenantId, ingredientId: id } });
          const adjustmentCount = await manager
            .getRepository(MenuRecipeOptionAdjustmentEntity)
            .count({ where: { tenantId: actor.tenantId, ingredientId: id } });
          if (baseCount + adjustmentCount > 0) throw this.ingredientInUse();
        }
        if (input.requiresExpiry === true && !ingredient.requiresExpiry) {
          const missingExpiry = await manager
            .getRepository(StockBatchEntity)
            .createQueryBuilder('batch')
            .where('batch.ingredient_id = :id', { id })
            .andWhere('batch.tenant_id = :tenantId', {
              tenantId: actor.tenantId,
            })
            .andWhere('batch.remaining_quantity > 0')
            .andWhere('batch.expires_on IS NULL')
            .getCount();
          if (missingExpiry > 0) throw this.expiryPolicyConflict();
        }
        Object.assign(ingredient, input);
        await repository.save(ingredient);
        await this.audit(manager, actor, 'ingredient.updated', id, requestId, {
          fields: Object.keys(input),
        });
      });
      return this.getIngredient(actor.tenantId, id);
    } catch (error) {
      this.throwUnique(
        error,
        'INGREDIENT_NAME_EXISTS',
        'Ingredient name is already in use',
      );
      throw error;
    }
  }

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
    if (!purchase) throw this.purchaseNotFound();
    return this.toPurchase(purchase, await this.purchaseItems(tenantId, id));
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
      await this.audit(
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
      if (!locked) throw this.purchaseNotFound();
      if (locked.status !== PurchaseStatus.DRAFT)
        throw this.purchaseNotEditable();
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
      await this.audit(manager, actor, 'purchase.updated', id, requestId, {
        fields: Object.keys(input),
      });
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
      if (!purchase) throw this.purchaseNotFound();
      if (purchase.status === PurchaseStatus.RECEIVED) {
        if (
          purchase.receiveIdempotencyKey === key &&
          purchase.receiveRequestHash === requestHash
        )
          return {
            data: this.toPurchase(
              purchase,
              await this.purchaseItems(actor.tenantId, id, manager),
            ),
            replay: true,
          };
        throw this.purchaseAlreadyReceived();
      }
      if (purchase.status === PurchaseStatus.CANCELLED)
        throw this.purchaseCancelled();
      if (
        purchase.receiveIdempotencyKey &&
        purchase.receiveIdempotencyKey !== key
      )
        throw this.idempotencyKeyReused();
      const receivedAt = new Date(input.receivedAt);
      await this.validateReceiveDate(
        actor.tenantId,
        purchase.purchasedOn,
        receivedAt,
      );
      const items = await this.purchaseItems(actor.tenantId, id, manager);
      if (!items.length) throw this.purchaseInvalid();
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
      await this.audit(manager, actor, 'purchase.received', id, requestId, {
        itemCount: items.length,
      });
      return { data: this.toPurchase(purchase, items), replay: false };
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
      if (!locked) throw this.purchaseNotFound();
      if (locked.status === PurchaseStatus.RECEIVED)
        throw this.purchaseAlreadyReceived();
      if (locked.status === PurchaseStatus.CANCELLED) return locked;
      locked.status = PurchaseStatus.CANCELLED;
      locked.cancelledBy = actor.id;
      locked.cancelledAt = new Date();
      await repository.save(locked);
      await this.audit(manager, actor, 'purchase.cancelled', id, requestId, {});
      return locked;
    });
    return this.getPurchase(actor.tenantId, purchase.id);
  }

  async listBatches(tenantId: string, input: StockBatchListInput) {
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const today = formatLocalDate(new Date(), config.timezone);
    const query = this.dataSource
      .getRepository(StockBatchEntity)
      .createQueryBuilder('batch')
      .where('batch.tenant_id = :tenantId', { tenantId });
    if (input.ingredientId)
      query.andWhere('batch.ingredient_id = :ingredientId', {
        ingredientId: input.ingredientId,
      });
    if (input.status === 'depleted')
      query.andWhere('batch.remaining_quantity = 0');
    if (input.status === 'expired')
      query.andWhere(
        'batch.remaining_quantity > 0 AND batch.expires_on < :today',
        { today },
      );
    if (input.status === 'available')
      query.andWhere(
        'batch.remaining_quantity > 0 AND (batch.expires_on IS NULL OR batch.expires_on >= :today)',
        { today },
      );
    if (input.expiringWithinDays !== undefined) {
      const until = addDays(today, input.expiringWithinDays);
      query.andWhere('batch.expires_on BETWEEN :today AND :until', {
        today,
        until,
      });
    }
    const [batches, total] = await query
      .orderBy('batch.expires_on', 'ASC', 'NULLS LAST')
      .addOrderBy('batch.received_at', 'ASC')
      .addOrderBy('batch.id', 'ASC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    return new PaginatedResult(
      batches.map((batch) => this.toBatch(batch, today)),
      { page: input.page, limit: input.limit, total },
    );
  }

  async listLedger(tenantId: string, input: StockLedgerListInput) {
    const query = this.dataSource
      .getRepository(StockLedgerEntryEntity)
      .createQueryBuilder('entry')
      .where('entry.tenant_id = :tenantId', { tenantId });
    if (input.ingredientId)
      query.andWhere('entry.ingredient_id = :ingredientId', {
        ingredientId: input.ingredientId,
      });
    if (input.batchId)
      query.andWhere('entry.batch_id = :batchId', { batchId: input.batchId });
    if (input.movementType)
      query.andWhere('entry.movement_type = :movementType', {
        movementType: input.movementType,
      });
    if (input.from)
      query.andWhere('entry.effective_at >= :from', {
        from: new Date(input.from),
      });
    if (input.to)
      query.andWhere('entry.effective_at <= :to', { to: new Date(input.to) });
    const [entries, total] = await query
      .orderBy('entry.effective_at', 'DESC')
      .addOrderBy('entry.id', 'DESC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    return new PaginatedResult(
      entries.map((entry) => this.toLedger(entry)),
      { page: input.page, limit: input.limit, total },
    );
  }

  async getRecipe(tenantId: string, menuItemId: string) {
    await this.requireMenu(tenantId, menuItemId);
    return this.recipeResponse(this.dataSource.manager, tenantId, menuItemId);
  }

  async updateRecipe(
    actor: AuthenticatedUser,
    menuItemId: string,
    input: MenuRecipeInput,
    requestId: string | null,
  ) {
    const result = await this.dataSource.transaction(async (manager) => {
      await this.requireMenu(actor.tenantId, menuItemId, manager);
      const recipeRepository = manager.getRepository(MenuRecipeEntity);
      const existing = await recipeRepository.findOne({
        where: { tenantId: actor.tenantId, menuItemId },
        lock: { mode: 'pessimistic_write' },
      });
      const currentRevision = existing?.revision ?? 0;
      if (currentRevision !== input.expectedRevision)
        throw this.recipeRevisionConflict();
      await this.validateRecipeInput(
        manager,
        actor.tenantId,
        menuItemId,
        input,
      );
      const choices = await manager.getRepository(MenuOptionChoiceEntity).find({
        where: {
          tenantId: actor.tenantId,
          id: In(
            input.optionAdjustments.map(
              (adjustment) => adjustment.optionChoiceId,
            ),
          ),
        },
      });
      const menuGroups = choices.length
        ? await manager.getRepository(MenuOptionGroupEntity).find({
            where: {
              tenantId: actor.tenantId,
              id: In([...new Set(choices.map((choice) => choice.groupId))]),
            },
          })
        : [];
      const choiceMenuIds = new Set(
        menuGroups.map((group) => group.menuItemId),
      );
      if ([...choiceMenuIds].some((id) => id !== menuItemId))
        throw this.recipeInvalid(
          'Option choice does not belong to this menu item',
        );
      const allGroups = await manager
        .getRepository(MenuOptionGroupEntity)
        .find({ where: { tenantId: actor.tenantId, menuItemId } });
      const allChoices = allGroups.length
        ? await manager.getRepository(MenuOptionChoiceEntity).find({
            where: {
              tenantId: actor.tenantId,
              groupId: In(allGroups.map((group) => group.id)),
            },
          })
        : [];
      const allChoiceIds = allChoices.map((choice) => choice.id);
      if (input.components.length === 0) {
        if (existing) {
          await manager
            .getRepository(MenuRecipeComponentEntity)
            .delete({ tenantId: actor.tenantId, menuItemId });
          if (allChoiceIds.length)
            await manager
              .getRepository(MenuRecipeOptionAdjustmentEntity)
              .delete({
                optionChoiceId: In(allChoiceIds),
                tenantId: actor.tenantId,
              });
          await recipeRepository.remove(existing);
        }
        await this.audit(
          manager,
          actor,
          'menu_recipe.removed',
          menuItemId,
          requestId,
          {},
        );
        return this.recipeResponse(manager, actor.tenantId, menuItemId);
      }
      const recipe =
        existing ??
        recipeRepository.create({
          tenantId: actor.tenantId,
          menuItemId,
          revision: 1,
          updatedBy: actor.id,
        });
      recipe.revision = currentRevision + 1;
      recipe.updatedBy = actor.id;
      await recipeRepository.save(recipe);
      await manager
        .getRepository(MenuRecipeComponentEntity)
        .delete({ tenantId: actor.tenantId, menuItemId });
      if (allChoiceIds.length)
        await manager.getRepository(MenuRecipeOptionAdjustmentEntity).delete({
          tenantId: actor.tenantId,
          optionChoiceId: In(allChoiceIds),
        });
      await manager.getRepository(MenuRecipeComponentEntity).save(
        input.components.map((component) => ({
          id: randomUUID(),
          tenantId: actor.tenantId,
          menuItemId,
          ingredientId: component.ingredientId,
          quantity: component.quantity,
        })),
      );
      const adjustments = input.optionAdjustments.flatMap((adjustment) =>
        adjustment.components.map((component) => ({
          id: randomUUID(),
          tenantId: actor.tenantId,
          optionChoiceId: adjustment.optionChoiceId,
          ingredientId: component.ingredientId,
          quantityDelta: component.quantityDelta,
        })),
      );
      if (adjustments.length)
        await manager
          .getRepository(MenuRecipeOptionAdjustmentEntity)
          .save(adjustments);
      await this.audit(
        manager,
        actor,
        'menu_recipe.updated',
        menuItemId,
        requestId,
        {
          revision: recipe.revision,
          componentCount: input.components.length,
          adjustmentCount: adjustments.length,
        },
      );
      return this.recipeResponse(manager, actor.tenantId, menuItemId);
    });
    return result;
  }

  async resolveMenuRequirements(
    manager: EntityManager,
    tenantId: string,
    menuItemId: string,
    optionChoiceIds: string[],
    quantity: number,
  ): Promise<MenuRequirementResult> {
    const recipe = await manager
      .getRepository(MenuRecipeEntity)
      .findOne({ where: { tenantId, menuItemId } });
    if (!recipe) return { tracked: false, revision: null, requirements: [] };
    const components = await manager
      .getRepository(MenuRecipeComponentEntity)
      .find({ where: { tenantId, menuItemId } });
    const adjustments = optionChoiceIds.length
      ? await manager
          .getRepository(MenuRecipeOptionAdjustmentEntity)
          .find({ where: { tenantId, optionChoiceId: In(optionChoiceIds) } })
      : [];
    const ingredientIds = [
      ...new Set([
        ...components.map((component) => component.ingredientId),
        ...adjustments.map((adjustment) => adjustment.ingredientId),
      ]),
    ];
    const ingredients = await manager
      .getRepository(IngredientEntity)
      .find({ where: { tenantId, id: In(ingredientIds) } });
    const ingredientMap = new Map(
      ingredients.map((ingredient) => [ingredient.id, ingredient]),
    );
    const quantities = new Map<string, bigint>();
    for (const component of components)
      quantities.set(component.ingredientId, BigInt(component.quantity));
    for (const adjustment of adjustments)
      quantities.set(
        adjustment.ingredientId,
        (quantities.get(adjustment.ingredientId) ?? 0n) +
          BigInt(adjustment.quantityDelta),
      );
    const requirements: InventoryRequirement[] = [];
    for (const [ingredientId, perUnit] of quantities) {
      if (perUnit < 0n)
        throw this.recipeInvalid(
          'Selected option produces a negative ingredient quantity',
        );
      if (perUnit === 0n) continue;
      const ingredient = ingredientMap.get(ingredientId);
      if (!ingredient) throw this.ingredientNotFound();
      requirements.push({
        ingredientId,
        ingredientName: ingredient.name,
        baseUnit: ingredient.baseUnit,
        quantityPerUnit: this.toSafeNumber(perUnit),
        totalQuantity: this.toSafeNumber(perUnit * BigInt(quantity)),
      });
    }
    return { tracked: true, revision: recipe.revision, requirements };
  }

  async getAvailabilityMap(tenantId: string, menuIds: string[]) {
    const result = new Map<
      string,
      {
        inventoryTracked: boolean;
        inventoryAvailable: boolean | null;
        effectiveAvailable: boolean;
      }
    >();
    if (!menuIds.length) return result;
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const today = formatLocalDate(new Date(), config.timezone);
    const recipes = await this.dataSource
      .getRepository(MenuRecipeEntity)
      .find({ where: { tenantId, menuItemId: In(menuIds) } });
    const recipeByMenu = new Map(
      recipes.map((recipe) => [recipe.menuItemId, recipe]),
    );
    const components = recipes.length
      ? await this.dataSource.getRepository(MenuRecipeComponentEntity).find({
          where: {
            menuItemId: In(recipes.map((recipe) => recipe.menuItemId)),
            tenantId,
          },
        })
      : [];
    const ingredientIds = [
      ...new Set(components.map((component) => component.ingredientId)),
    ];
    const stock = ingredientIds.length
      ? await this.validStockMap(tenantId, ingredientIds, today)
      : new Map<string, bigint>();
    const grouped = new Map<string, typeof components>();
    for (const component of components)
      grouped.set(component.menuItemId, [
        ...(grouped.get(component.menuItemId) ?? []),
        component,
      ]);
    const menus = await this.dataSource
      .getRepository(MenuItemEntity)
      .find({ where: { tenantId, id: In(menuIds) } });
    for (const menu of menus) {
      const recipe = recipeByMenu.get(menu.id);
      if (!recipe)
        result.set(menu.id, {
          inventoryTracked: false,
          inventoryAvailable: null,
          effectiveAvailable: menu.isAvailable,
        });
      else {
        const available = (grouped.get(menu.id) ?? []).every(
          (component) =>
            (stock.get(component.ingredientId) ?? 0n) >=
            BigInt(component.quantity),
        );
        result.set(menu.id, {
          inventoryTracked: true,
          inventoryAvailable: available,
          effectiveAvailable: menu.isAvailable && available,
        });
      }
    }
    return result;
  }

  async assertCartStock(
    manager: EntityManager,
    tenantId: string,
    requirements: InventoryRequirement[],
  ) {
    const byIngredient = new Map<string, bigint>();
    for (const requirement of requirements)
      byIngredient.set(
        requirement.ingredientId,
        (byIngredient.get(requirement.ingredientId) ?? 0n) +
          BigInt(requirement.totalQuantity),
      );
    if (!byIngredient.size) return;
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const stock = await this.validStockMap(
      tenantId,
      [...byIngredient.keys()],
      formatLocalDate(new Date(), config.timezone),
      manager,
    );
    for (const [ingredientId, required] of byIngredient)
      if ((stock.get(ingredientId) ?? 0n) < required)
        throw new ConflictException({
          code: 'INSUFFICIENT_STOCK',
          message: 'Stok valid tidak mencukupi untuk pesanan ini',
        });
  }

  async saveOrderRequirementSnapshots(
    manager: EntityManager,
    tenantId: string,
    orderItemId: string,
    result: MenuRequirementResult,
  ) {
    if (!result.tracked || !result.requirements.length) return;
    await manager.getRepository(OrderItemIngredientSnapshotEntity).save(
      result.requirements.map((requirement) => ({
        id: randomUUID(),
        tenantId,
        orderItemId,
        ingredientId: requirement.ingredientId,
        ingredientNameSnapshot: requirement.ingredientName,
        baseUnitSnapshot: requirement.baseUnit,
        recipeRevision: result.revision ?? 0,
        quantityPerUnit: requirement.quantityPerUnit,
        totalQuantity: requirement.totalQuantity,
      })),
    );
  }

  private async recipeResponse(
    manager: EntityManager,
    tenantId: string,
    menuItemId: string,
  ) {
    const recipe = await manager
      .getRepository(MenuRecipeEntity)
      .findOne({ where: { tenantId, menuItemId } });
    if (!recipe)
      return {
        menuItemId,
        revision: 0,
        components: [],
        optionAdjustments: [],
        inventoryTracked: false,
      };
    const components = await manager
      .getRepository(MenuRecipeComponentEntity)
      .find({ where: { tenantId, menuItemId } });
    const adjustments = await manager
      .getRepository(MenuRecipeOptionAdjustmentEntity)
      .createQueryBuilder('adjustment')
      .innerJoin(
        MenuOptionChoiceEntity,
        'choice',
        'choice.id = adjustment.option_choice_id',
      )
      .innerJoin(
        MenuOptionGroupEntity,
        'option_group',
        'option_group.id = choice.group_id',
      )
      .where('option_group.menu_item_id = :menuItemId', { menuItemId })
      .andWhere('adjustment.tenant_id = :tenantId', { tenantId })
      .andWhere('choice.tenant_id = :tenantId', { tenantId })
      .andWhere('option_group.tenant_id = :tenantId', { tenantId })
      .getMany();
    const ingredientIds = [
      ...new Set([
        ...components.map((component) => component.ingredientId),
        ...adjustments.map((adjustment) => adjustment.ingredientId),
      ]),
    ];
    const ingredients = ingredientIds.length
      ? await manager
          .getRepository(IngredientEntity)
          .find({ where: { tenantId, id: In(ingredientIds) } })
      : [];
    const ingredientMap = new Map(
      ingredients.map((ingredient) => [ingredient.id, ingredient]),
    );
    return {
      menuItemId,
      revision: recipe.revision,
      components: components.map((component) => ({
        ingredientId: component.ingredientId,
        ingredientName:
          ingredientMap.get(component.ingredientId)?.name ??
          'Unknown ingredient',
        baseUnit:
          ingredientMap.get(component.ingredientId)?.baseUnit ?? 'piece',
        quantity: component.quantity,
      })),
      optionAdjustments: adjustments.map((adjustment) => ({
        optionChoiceId: adjustment.optionChoiceId,
        ingredientId: adjustment.ingredientId,
        ingredientName:
          ingredientMap.get(adjustment.ingredientId)?.name ??
          'Unknown ingredient',
        baseUnit:
          ingredientMap.get(adjustment.ingredientId)?.baseUnit ?? 'piece',
        quantityDelta: adjustment.quantityDelta,
      })),
      inventoryTracked: true,
    };
  }

  private async validateRecipeInput(
    manager: EntityManager,
    tenantId: string,
    menuItemId: string,
    input: MenuRecipeInput,
  ) {
    const ingredientIds = [
      ...new Set([
        ...input.components.map((component) => component.ingredientId),
        ...input.optionAdjustments.flatMap((adjustment) =>
          adjustment.components.map((component) => component.ingredientId),
        ),
      ]),
    ];
    const ingredients = await manager
      .getRepository(IngredientEntity)
      .find({ where: { tenantId, id: In(ingredientIds) } });
    if (
      ingredients.length !== ingredientIds.length ||
      ingredients.some((ingredient) => !ingredient.isActive)
    )
      throw this.recipeInvalid(
        'Recipe references an inactive or unknown ingredient',
      );
    if (
      new Set(input.components.map((component) => component.ingredientId))
        .size !== input.components.length
    )
      throw this.recipeInvalid('Duplicate base recipe ingredient');
    for (const adjustment of input.optionAdjustments)
      if (
        new Set(
          adjustment.components.map((component) => component.ingredientId),
        ).size !== adjustment.components.length
      )
        throw this.recipeInvalid('Duplicate option adjustment ingredient');
    const choices = input.optionAdjustments.length
      ? await manager.getRepository(MenuOptionChoiceEntity).find({
          where: {
            tenantId,
            id: In(
              input.optionAdjustments.map(
                (adjustment) => adjustment.optionChoiceId,
              ),
            ),
          },
        })
      : [];
    if (
      new Set(
        input.optionAdjustments.map((adjustment) => adjustment.optionChoiceId),
      ).size !== input.optionAdjustments.length
    )
      throw this.recipeInvalid('Duplicate option choice adjustment');
    if (
      choices.length !==
      new Set(
        input.optionAdjustments.map((adjustment) => adjustment.optionChoiceId),
      ).size
    )
      throw this.recipeInvalid('Unknown option choice');
    const groups = choices.length
      ? await manager.getRepository(MenuOptionGroupEntity).find({
          where: {
            tenantId,
            id: In([...new Set(choices.map((choice) => choice.groupId))]),
          },
        })
      : [];
    if (groups.some((group) => group.menuItemId !== menuItemId))
      throw this.recipeInvalid(
        'Option choice does not belong to this menu item',
      );
    const base = new Map(
      input.components.map((component) => [
        component.ingredientId,
        BigInt(component.quantity),
      ]),
    );
    const deltasByGroup = new Map<string, Map<string, bigint>>();
    for (const adjustment of input.optionAdjustments) {
      const choice = choices.find(
        (candidate) => candidate.id === adjustment.optionChoiceId,
      )!;
      const groupMap =
        deltasByGroup.get(choice.groupId) ?? new Map<string, bigint>();
      deltasByGroup.set(choice.groupId, groupMap);
      for (const component of adjustment.components)
        groupMap.set(
          component.ingredientId,
          (groupMap.get(component.ingredientId) ?? 0n) +
            BigInt(component.quantityDelta),
        );
    }
    const ingredientIdsForValidation = new Set([
      ...base.keys(),
      ...input.optionAdjustments.flatMap((adjustment) =>
        adjustment.components.map((component) => component.ingredientId),
      ),
    ]);
    for (const ingredientId of ingredientIdsForValidation) {
      const baseQuantity = base.get(ingredientId) ?? 0n;
      let worst = 0n;
      for (const group of groups) {
        const groupDeltas =
          deltasByGroup.get(group.id) ?? new Map<string, bigint>();
        const negatives = [...groupDeltas.entries()]
          .filter(
            ([candidateId, delta]) =>
              candidateId === ingredientId && delta < 0n,
          )
          .map(([, delta]) => delta)
          .sort((a, b) => Number(a - b));
        worst += negatives
          .slice(0, group.maxSelections)
          .reduce((sum, delta) => sum + delta, 0n);
      }
      if (baseQuantity + worst < 0n)
        throw this.recipeInvalid(
          'Option adjustments may produce a negative ingredient quantity',
        );
    }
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
      throw this.purchaseInvalid();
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
      if (!ingredient || !ingredient.isActive) throw this.purchaseInvalid();
      if (ingredient.requiresExpiry && !item.expiresOn)
        throw this.expiryRequired();
      if (item.expiresOn && item.expiresOn < receivedDate)
        throw this.expiryInvalid();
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
      this.toPurchase(purchase, byPurchase.get(purchase.id) ?? []),
    );
  }

  private toPurchase(purchase: PurchaseEntity, items: PurchaseItemEntity[]) {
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

  private toIngredient(ingredient: IngredientEntity) {
    return {
      id: ingredient.id,
      name: ingredient.name,
      baseUnit: ingredient.baseUnit,
      requiresExpiry: ingredient.requiresExpiry,
      lowStockThreshold: ingredient.lowStockThreshold,
      isActive: ingredient.isActive,
    };
  }

  private toBatch(batch: StockBatchEntity, today: string) {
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

  private toLedger(entry: StockLedgerEntryEntity) {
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

  private async stockSummaries(tenantId: string, ids: string[], today: string) {
    const summaries = new Map<
      string,
      {
        validQuantity: number;
        expiredQuantity: number;
        lowStockThreshold: number;
        stockStatus: string;
      }
    >();
    if (!ids.length) return summaries;
    const ingredients = await this.dataSource
      .getRepository(IngredientEntity)
      .find({ where: { tenantId, id: In(ids) } });
    const rows = await this.dataSource
      .getRepository(StockBatchEntity)
      .createQueryBuilder('batch')
      .select('batch.ingredient_id', 'ingredientId')
      .addSelect(
        `COALESCE(SUM(CASE WHEN batch.remaining_quantity > 0 AND (batch.expires_on IS NULL OR batch.expires_on >= :today) THEN batch.remaining_quantity ELSE 0 END), 0)`,
        'validQuantity',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN batch.remaining_quantity > 0 AND batch.expires_on < :today THEN batch.remaining_quantity ELSE 0 END), 0)`,
        'expiredQuantity',
      )
      .where('batch.ingredient_id IN (:...ids)', { ids })
      .andWhere('batch.tenant_id = :tenantId', { tenantId })
      .setParameter('today', today)
      .groupBy('batch.ingredient_id')
      .getRawMany<{
        ingredientId: string;
        validQuantity: string;
        expiredQuantity: string;
      }>();
    const rowsById = new Map(rows.map((row) => [row.ingredientId, row]));
    for (const ingredient of ingredients) {
      const row = rowsById.get(ingredient.id);
      const validQuantity = this.toSafeNumber(
        BigInt(row?.validQuantity ?? '0'),
      );
      const expiredQuantity = this.toSafeNumber(
        BigInt(row?.expiredQuantity ?? '0'),
      );
      summaries.set(ingredient.id, {
        validQuantity,
        expiredQuantity,
        lowStockThreshold: ingredient.lowStockThreshold,
        stockStatus:
          validQuantity === 0
            ? 'out_of_stock'
            : validQuantity <= ingredient.lowStockThreshold
              ? 'low_stock'
              : 'in_stock',
      });
    }
    return summaries;
  }

  private emptyStock(threshold: number) {
    return {
      validQuantity: 0,
      expiredQuantity: 0,
      lowStockThreshold: threshold,
      stockStatus: 'out_of_stock',
    };
  }

  private async validStockMap(
    tenantId: string,
    ids: string[],
    today: string,
    manager = this.dataSource.manager,
  ) {
    const rows = await manager
      .getRepository(StockBatchEntity)
      .createQueryBuilder('batch')
      .select('batch.ingredient_id', 'ingredientId')
      .addSelect('COALESCE(SUM(batch.remaining_quantity), 0)', 'quantity')
      .where('batch.ingredient_id IN (:...ids)', { ids })
      .andWhere('batch.tenant_id = :tenantId', { tenantId })
      .andWhere('batch.remaining_quantity > 0')
      .andWhere('(batch.expires_on IS NULL OR batch.expires_on >= :today)', {
        today,
      })
      .groupBy('batch.ingredient_id')
      .getRawMany<{ ingredientId: string; quantity: string }>();
    return new Map(rows.map((row) => [row.ingredientId, BigInt(row.quantity)]));
  }

  private async requireMenu(
    tenantId: string,
    id: string,
    manager = this.dataSource.manager,
  ) {
    const menu = await manager
      .getRepository(MenuItemEntity)
      .findOneBy({ tenantId, id });
    if (!menu)
      throw new NotFoundException({
        code: 'MENU_ITEM_NOT_FOUND',
        message: 'Menu tidak ditemukan',
      });
    return menu;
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

  private async audit(
    manager: EntityManager,
    actor: AuthenticatedUser,
    action: string,
    targetId: string,
    requestId: string | null,
    metadata: Record<string, unknown>,
  ) {
    await this.authService.writeAudit(manager, {
      tenantId: actor.tenantId,
      actorUserId: actor.id,
      action,
      targetType: 'inventory',
      targetId,
      requestId,
      metadata,
    });
  }

  private throwUnique(error: unknown, code: string, message: string) {
    if (
      error &&
      typeof error === 'object' &&
      'driverError' in error &&
      (error.driverError as { code?: string }).code === '23505'
    )
      throw new ConflictException({ code, message });
  }

  private ingredientNotFound() {
    return new NotFoundException({
      code: 'INGREDIENT_NOT_FOUND',
      message: 'Bahan tidak ditemukan',
    });
  }
  private ingredientInUse() {
    return new ConflictException({
      code: 'INGREDIENT_IN_USE',
      message: 'Bahan masih digunakan dalam resep',
    });
  }
  private expiryPolicyConflict() {
    return new ConflictException({
      code: 'EXPIRY_POLICY_CONFLICT',
      message: 'Stok yang ada memerlukan penyesuaian kebijakan kedaluwarsa',
    });
  }
  private expiryRequired() {
    return new BadRequestException({
      code: 'EXPIRY_REQUIRED',
      message: 'Tanggal kedaluwarsa wajib diisi untuk bahan ini',
    });
  }
  private expiryInvalid() {
    return new BadRequestException({
      code: 'EXPIRY_INVALID',
      message: 'Tanggal kedaluwarsa tidak valid untuk tanggal penerimaan',
    });
  }
  private purchaseNotFound() {
    return new NotFoundException({
      code: 'PURCHASE_NOT_FOUND',
      message: 'Pembelian tidak ditemukan',
    });
  }
  private purchaseNotEditable() {
    return new ConflictException({
      code: 'PURCHASE_NOT_EDITABLE',
      message: 'Hanya draf pembelian yang dapat diubah',
    });
  }
  private purchaseCancelled() {
    return new ConflictException({
      code: 'PURCHASE_CANCELLED',
      message: 'Pembelian sudah dibatalkan',
    });
  }
  private purchaseAlreadyReceived() {
    return new ConflictException({
      code: 'PURCHASE_ALREADY_RECEIVED',
      message: 'Pembelian sudah diterima',
    });
  }
  private purchaseInvalid() {
    return new BadRequestException({
      code: 'PURCHASE_INVALID',
      message: 'Item pembelian tidak valid',
    });
  }
  private idempotencyKeyReused() {
    return new ConflictException({
      code: 'IDEMPOTENCY_KEY_REUSED',
      message: 'Idempotency key sudah dipakai untuk permintaan lain',
    });
  }
  private recipeRevisionConflict() {
    return new ConflictException({
      code: 'BOM_REVISION_CONFLICT',
      message: 'Resep sudah diubah; muat ulang data terbaru',
    });
  }
  private recipeInvalid(message: string) {
    return new BadRequestException({ code: 'BOM_INVALID', message });
  }

  private toSafeNumber(value: bigint) {
    const number = Number(value);
    if (!Number.isSafeInteger(number))
      throw new ServiceUnavailableException({
        code: 'RESTAURANT_NOT_READY',
        message: 'Inventory value exceeds JSON safe integer range',
      });
    return number;
  }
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

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
