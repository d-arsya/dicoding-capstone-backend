import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum TenantStatus {
  PENDING = 'pending',
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

@Entity({ name: 'tenants' })
@Index('uq_tenants_slug', ['slug'], { unique: true })
@Index('uq_tenants_hostname', ['hostname'], { unique: true })
export class RestaurantConfigEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 80 })
  slug!: string;

  @Column({ type: 'varchar', length: 253 })
  hostname!: string;

  @Column({ type: 'enum', enum: TenantStatus, enumName: 'tenant_status' })
  status!: TenantStatus;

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

  @Column({ name: 'chatbot_enabled', type: 'boolean', default: false })
  chatbotEnabled!: boolean;

  @Column({ name: 'chatbot_knowledge', type: 'text', default: '' })
  chatbotKnowledge!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
