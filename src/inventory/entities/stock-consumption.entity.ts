import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'stock_consumptions' })
export class StockConsumptionEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @Column({ name: 'order_item_id', type: 'uuid' })
  orderItemId!: string;

  @Column({ name: 'ingredient_snapshot_id', type: 'uuid' })
  ingredientSnapshotId!: string;

  @Column({ name: 'stock_batch_id', type: 'uuid' })
  stockBatchId!: string;

  @Column({ type: 'bigint', transformer: safeIntegerTransformer })
  quantity!: number;

  @Column({ type: 'bigint', transformer: safeIntegerTransformer })
  cost!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
