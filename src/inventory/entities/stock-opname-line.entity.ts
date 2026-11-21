import { Column, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';
import { IngredientBaseUnit } from './ingredient.entity.js';

export enum StockOpnameReason {
  DAMAGED = 'damaged',
  SHRINKAGE = 'shrinkage',
  SPILLED = 'spilled',
  EXPIRED = 'expired',
  COUNT_CORRECTION = 'count_correction',
}

@Entity({ name: 'stock_opname_lines' })
export class StockOpnameLineEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'stock_opname_id', type: 'uuid' })
  stockOpnameId!: string;

  @Column({ name: 'ingredient_id', type: 'uuid' })
  ingredientId!: string;

  @Column({ name: 'ingredient_name_snapshot', type: 'varchar', length: 160 })
  ingredientNameSnapshot!: string;

  @Column({
    name: 'base_unit_snapshot',
    type: 'enum',
    enum: IngredientBaseUnit,
    enumName: 'ingredient_base_unit',
  })
  baseUnitSnapshot!: IngredientBaseUnit;

  @Column({ name: 'requires_expiry_snapshot', type: 'boolean' })
  requiresExpirySnapshot!: boolean;

  @Column({
    name: 'initial_valid_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  initialValidQuantity!: number;

  @Column({
    name: 'initial_expired_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  initialExpiredQuantity!: number;

  @Column({
    name: 'counted_against_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  countedAgainstQuantity!: number | null;

  @Column({
    name: 'counted_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  countedQuantity!: number | null;

  @Column({
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  variance!: number | null;

  @Column({
    type: 'enum',
    enum: StockOpnameReason,
    enumName: 'stock_opname_reason',
    nullable: true,
  })
  reason!: StockOpnameReason | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;

  @Column({
    name: 'gain_total_cost',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  gainTotalCost!: number | null;

  @Column({ name: 'gain_expires_on', type: 'date', nullable: true })
  gainExpiresOn!: string | null;

  @Column({
    name: 'cost_delta',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  costDelta!: number | null;

  @Column({ name: 'counted_at', type: 'timestamptz', nullable: true })
  countedAt!: Date | null;
}
