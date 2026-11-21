import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { MenuItemEntity } from '../catalog/entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from '../catalog/entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from '../catalog/entities/menu-option-group.entity.js';
import { IngredientEntity } from './entities/ingredient.entity.js';
import { MenuRecipeComponentEntity } from './entities/menu-recipe-component.entity.js';
import { MenuRecipeEntity } from './entities/menu-recipe.entity.js';
import { MenuRecipeOptionAdjustmentEntity } from './entities/menu-recipe-option-adjustment.entity.js';
import { audit } from './inventory-audit.js';
import { recipeInvalid, recipeRevisionConflict } from './inventory-errors.js';
import type { MenuRecipeInput } from './inventory.schemas.js';

@Injectable()
export class RecipeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
  ) {}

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
        throw recipeRevisionConflict();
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
        throw recipeInvalid('Option choice does not belong to this menu item');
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
        await audit(
          this.authService,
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
      await audit(
        this.authService,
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
      throw recipeInvalid(
        'Recipe references an inactive or unknown ingredient',
      );
    if (
      new Set(input.components.map((component) => component.ingredientId))
        .size !== input.components.length
    )
      throw recipeInvalid('Duplicate base recipe ingredient');
    for (const adjustment of input.optionAdjustments)
      if (
        new Set(
          adjustment.components.map((component) => component.ingredientId),
        ).size !== adjustment.components.length
      )
        throw recipeInvalid('Duplicate option adjustment ingredient');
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
      throw recipeInvalid('Duplicate option choice adjustment');
    if (
      choices.length !==
      new Set(
        input.optionAdjustments.map((adjustment) => adjustment.optionChoiceId),
      ).size
    )
      throw recipeInvalid('Unknown option choice');
    const groups = choices.length
      ? await manager.getRepository(MenuOptionGroupEntity).find({
          where: {
            tenantId,
            id: In([...new Set(choices.map((choice) => choice.groupId))]),
          },
        })
      : [];
    if (groups.some((group) => group.menuItemId !== menuItemId))
      throw recipeInvalid('Option choice does not belong to this menu item');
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
        throw recipeInvalid(
          'Option adjustments may produce a negative ingredient quantity',
        );
    }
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
}
