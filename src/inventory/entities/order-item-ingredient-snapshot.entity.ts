import { Column, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'order_item_ingredient_snapshots' })
export class OrderItemIngredientSnapshotEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'order_item_id', type: 'uuid' })
  orderItemId!: string;

  @Column({ name: 'ingredient_id', type: 'uuid' })
  ingredientId!: string;

  @Column({ name: 'ingredient_name_snapshot', type: 'varchar', length: 160 })
  ingredientNameSnapshot!: string;

  @Column({ name: 'base_unit_snapshot', type: 'varchar', length: 32 })
  baseUnitSnapshot!: string;

  @Column({ name: 'recipe_revision', type: 'integer' })
  recipeRevision!: number;

  @Column({
    name: 'quantity_per_unit',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  quantityPerUnit!: number;

  @Column({
    name: 'total_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  totalQuantity!: number;
}
