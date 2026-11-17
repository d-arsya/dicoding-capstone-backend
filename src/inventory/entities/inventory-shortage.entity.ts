import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'inventory_shortages' })
export class InventoryShortageEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @Column({ name: 'order_item_id', type: 'uuid' })
  orderItemId!: string;

  @Column({ name: 'ingredient_id', type: 'uuid' })
  ingredientId!: string;

  @Column({ name: 'ingredient_name_snapshot', type: 'varchar', length: 160 })
  ingredientNameSnapshot!: string;

  @Column({
    name: 'required_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  requiredQuantity!: number;

  @Column({
    name: 'allocated_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  allocatedQuantity!: number;

  @Column({
    name: 'missing_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  missingQuantity!: number;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  @Column({ name: 'resolved_by_opname_line_id', type: 'uuid', nullable: true })
  resolvedByOpnameLineId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
