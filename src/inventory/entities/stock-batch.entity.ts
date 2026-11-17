import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'stock_batches' })
export class StockBatchEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'ingredient_id', type: 'uuid' })
  ingredientId!: string;

  @Column({
    name: 'purchase_item_id',
    type: 'uuid',
    unique: true,
    nullable: true,
  })
  purchaseItemId!: string | null;

  @Column({
    name: 'stock_opname_line_id',
    type: 'uuid',
    unique: true,
    nullable: true,
  })
  stockOpnameLineId!: string | null;

  @Column({
    name: 'original_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  originalQuantity!: number;

  @Column({
    name: 'remaining_quantity',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  remainingQuantity!: number;

  @Column({
    name: 'original_cost',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  originalCost!: number;

  @Column({
    name: 'remaining_cost',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  remainingCost!: number;

  @Column({ name: 'expires_on', type: 'date', nullable: true })
  expiresOn!: string | null;

  @Column({ name: 'received_at', type: 'timestamptz' })
  receivedAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
