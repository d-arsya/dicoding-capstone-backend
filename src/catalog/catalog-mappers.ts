import type { CategoryEntity } from './entities/category.entity.js';
import type { MenuItemEntity } from './entities/menu-item.entity.js';
import type { MenuOptionChoiceEntity } from './entities/menu-option-choice.entity.js';
import type { MenuOptionGroupEntity } from './entities/menu-option-group.entity.js';

export function toCategory(category: CategoryEntity) {
  return {
    id: category.id,
    name: category.name,
    description: category.description,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
  };
}
export function toMenu(
  item: MenuItemEntity,
  availability?: {
    inventoryTracked: boolean;
    inventoryAvailable: boolean | null;
    effectiveAvailable: boolean;
  },
  publicMode = false,
) {
  const resolved = availability ?? {
    inventoryTracked: false,
    inventoryAvailable: null,
    effectiveAvailable: item.isAvailable,
  };
  return {
    id: item.id,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    price: item.price,
    sortOrder: item.sortOrder,
    isActive: item.isActive,
    isAvailable: publicMode ? resolved.effectiveAvailable : item.isAvailable,
    inventoryTracked: resolved.inventoryTracked,
    inventoryAvailable: resolved.inventoryAvailable,
    effectiveAvailable: resolved.effectiveAvailable,
  };
}
export function toGroup(
  group: MenuOptionGroupEntity,
  choices: MenuOptionChoiceEntity[],
) {
  return {
    id: group.id,
    name: group.name,
    minSelections: group.minSelections,
    maxSelections: group.maxSelections,
    sortOrder: group.sortOrder,
    isActive: group.isActive,
    choices: choices.map((choice) => toChoice(choice)),
  };
}
export function toChoice(choice: MenuOptionChoiceEntity) {
  return {
    id: choice.id,
    name: choice.name,
    priceDelta: choice.priceDelta,
    sortOrder: choice.sortOrder,
    isActive: choice.isActive,
  };
}

export function groupBy<T>(values: T[], key: (value: T) => string) {
  const result = new Map<string, T[]>();
  for (const value of values) {
    const group = key(value);
    const list = result.get(group) ?? [];
    list.push(value);
    result.set(group, list);
  }
  return result;
}
