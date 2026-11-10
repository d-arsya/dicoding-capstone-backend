import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'restaurant_config' })
@Index('uq_restaurant_config_singleton', ['singletonKey'], { unique: true })
export class RestaurantConfigEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'singleton_key', type: 'smallint', default: 1 })
  singletonKey!: number;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 120 })
  city!: string;

  @Column({ type: 'varchar', length: 64 })
  timezone!: string;

  @Column({ name: 'qr_base_url', type: 'varchar', length: 500 })
  qrBaseUrl!: string;

  @Column({ name: 'order_expiry_minutes', type: 'smallint', default: 15 })
  orderExpiryMinutes!: number;

  @Column({
    name: 'qris_storage_key',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  qrisStorageKey!: string | null;

  @Column({ name: 'qris_payload', type: 'text', nullable: true })
  qrisPayload!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
