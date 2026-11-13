import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'menu_recipe_components' })
@Unique('UQ_menu_recipe_components_ingredient', [
  'tenantId',
  'menuItemId',
  'ingredientId',
])
export class MenuRecipeComponentEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'menu_item_id', type: 'uuid' })
  menuItemId!: string;

  @Column({ name: 'ingredient_id', type: 'uuid' })
  ingredientId!: string;

  @Column({ type: 'bigint', transformer: safeIntegerTransformer })
  quantity!: number;
}
