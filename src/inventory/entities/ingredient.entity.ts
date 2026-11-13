import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

export enum IngredientBaseUnit {
  GRAM = 'gram',
  MILLILITER = 'milliliter',
  PIECE = 'piece',
}

@Entity({ name: 'ingredients' })
export class IngredientEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 160 })
  name!: string;

  @Column({
    name: 'base_unit',
    type: 'enum',
    enum: IngredientBaseUnit,
    enumName: 'ingredient_base_unit',
  })
  baseUnit!: IngredientBaseUnit;

  @Column({ name: 'requires_expiry', type: 'boolean', default: false })
  requiresExpiry!: boolean;

  @Column({
    name: 'low_stock_threshold',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    default: 0,
  })
  lowStockThreshold!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
