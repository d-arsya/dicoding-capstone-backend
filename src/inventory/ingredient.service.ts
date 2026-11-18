import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, In } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import {
  IngredientEntity,
  IngredientBaseUnit,
} from './entities/ingredient.entity.js';
import { MenuRecipeComponentEntity } from './entities/menu-recipe-component.entity.js';
import { MenuRecipeOptionAdjustmentEntity } from './entities/menu-recipe-option-adjustment.entity.js';
import { StockBatchEntity } from './entities/stock-batch.entity.js';
import { StockLedgerEntryEntity } from './entities/stock-ledger-entry.entity.js';
import { audit } from './inventory-audit.js';
import {
  expiryPolicyConflict,
  ingredientInUse,
  ingredientNotFound,
  throwUnique,
} from './inventory-errors.js';
import {
  addDays,
  emptyStock,
  formatLocalDate,
  toBatch,
  toIngredient,
  toLedger,
  toSafeNumber,
} from './inventory-mappers.js';
import type {
  IngredientCreateInput,
  IngredientListInput,
  IngredientUpdateInput,
  StockBatchListInput,
  StockLedgerListInput,
} from './inventory.schemas.js';

@Injectable()
export class IngredientService {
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
      ...toIngredient(ingredient),
      stock:
        summaries.get(ingredient.id) ??
        emptyStock(ingredient.lowStockThreshold),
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
    if (!ingredient) throw ingredientNotFound();
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const summaries = await this.stockSummaries(
      tenantId,
      [id],
      formatLocalDate(new Date(), config.timezone),
    );
    return {
      ...toIngredient(ingredient),
      stock: summaries.get(id) ?? emptyStock(ingredient.lowStockThreshold),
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
        await audit(
          this.authService,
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
      throwUnique(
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
        if (!ingredient) throw ingredientNotFound();
        if (input.isActive === false) {
          const baseCount = await manager
            .getRepository(MenuRecipeComponentEntity)
            .count({ where: { tenantId: actor.tenantId, ingredientId: id } });
          const adjustmentCount = await manager
            .getRepository(MenuRecipeOptionAdjustmentEntity)
            .count({ where: { tenantId: actor.tenantId, ingredientId: id } });
          if (baseCount + adjustmentCount > 0) throw ingredientInUse();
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
          if (missingExpiry > 0) throw expiryPolicyConflict();
        }
        Object.assign(ingredient, input);
        await repository.save(ingredient);
        await audit(
          this.authService,
          manager,
          actor,
          'ingredient.updated',
          id,
          requestId,
          {
            fields: Object.keys(input),
          },
        );
      });
      return this.getIngredient(actor.tenantId, id);
    } catch (error) {
      throwUnique(
        error,
        'INGREDIENT_NAME_EXISTS',
        'Ingredient name is already in use',
      );
      throw error;
    }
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
      batches.map((batch) => toBatch(batch, today)),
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
      entries.map((entry) => toLedger(entry)),
      { page: input.page, limit: input.limit, total },
    );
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
      const validQuantity = toSafeNumber(BigInt(row?.validQuantity ?? '0'));
      const expiredQuantity = toSafeNumber(BigInt(row?.expiredQuantity ?? '0'));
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
}
