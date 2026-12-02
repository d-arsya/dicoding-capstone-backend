import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'order_items' })
export class OrderItemEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @Column({ name: 'menu_item_id', type: 'uuid' })
  menuItemId!: string;

  @Column({ name: 'menu_name_snapshot', type: 'varchar', length: 160 })
  menuNameSnapshot!: string;

  @Column({
    name: 'unit_price',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  unitPrice!: number;

  @Column({
    name: 'option_price_delta',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    default: 0,
  })
  optionPriceDelta!: number;

  @Column({ type: 'smallint' })
  quantity!: number;

  @Column({
    name: 'line_total',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  lineTotal!: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ name: 'sort_order', type: 'smallint' })
  sortOrder!: number;

  @Column({ name: 'inventory_tracked', type: 'boolean', default: false })
  inventoryTracked!: boolean;

  @Column({
    name: 'actual_hpp',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  actualHpp!: number | null;

  @Column({ name: 'hpp_complete', type: 'boolean', nullable: true })
  hppComplete!: boolean | null;

  /** Daftar rekomendasi asal baris ini, bila pelanggan menambahkannya dari rekomendasi. */
  @Column({ name: 'recommendation_request_id', type: 'uuid', nullable: true })
  recommendationRequestId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
