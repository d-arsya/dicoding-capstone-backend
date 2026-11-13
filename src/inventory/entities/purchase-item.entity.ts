import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'purchase_items' })
export class PurchaseItemEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'purchase_id', type: 'uuid' })
  purchaseId!: string;

  @Column({ name: 'ingredient_id', type: 'uuid' })
  ingredientId!: string;

  @Column({ name: 'ingredient_name_snapshot', type: 'varchar', length: 160 })
  ingredientNameSnapshot!: string;

  @Column({ name: 'base_unit_snapshot', type: 'varchar', length: 32 })
  baseUnitSnapshot!: string;

  @Column({ type: 'bigint', transformer: safeIntegerTransformer })
  quantity!: number;

  @Column({
    name: 'total_cost',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  totalCost!: number;

  @Column({ name: 'expires_on', type: 'date', nullable: true })
  expiresOn!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
