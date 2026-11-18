import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, In, type EntityManager } from 'typeorm';
import { MenuItemEntity } from '../catalog/entities/menu-item.entity.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { IngredientEntity } from './entities/ingredient.entity.js';
import { MenuRecipeComponentEntity } from './entities/menu-recipe-component.entity.js';
import { MenuRecipeEntity } from './entities/menu-recipe.entity.js';
import { MenuRecipeOptionAdjustmentEntity } from './entities/menu-recipe-option-adjustment.entity.js';
import { OrderItemIngredientSnapshotEntity } from './entities/order-item-ingredient-snapshot.entity.js';
import { StockBatchEntity } from './entities/stock-batch.entity.js';
import { IngredientBaseUnit } from './entities/ingredient.entity.js';
import { ingredientNotFound, recipeInvalid } from './inventory-errors.js';
import { formatLocalDate, toSafeNumber } from './inventory-mappers.js';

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

@Injectable()
export class InventoryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
  ) {}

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
        throw recipeInvalid(
          'Selected option produces a negative ingredient quantity',
        );
      if (perUnit === 0n) continue;
      const ingredient = ingredientMap.get(ingredientId);
      if (!ingredient) throw ingredientNotFound();
      requirements.push({
        ingredientId,
        ingredientName: ingredient.name,
        baseUnit: ingredient.baseUnit,
        quantityPerUnit: toSafeNumber(perUnit),
        totalQuantity: toSafeNumber(perUnit * BigInt(quantity)),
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
}
