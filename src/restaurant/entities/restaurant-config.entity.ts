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

export enum QrisMode {
  MANUAL_PROOF = 'manual_proof',
  MIDTRANS = 'midtrans',
}

export enum MidtransCredentialMode {
  PLATFORM = 'platform',
  CUSTOM = 'custom',
}

export enum QrisMdrHandling {
  ABSORB = 'absorb',
  PASS_TO_CUSTOMER = 'pass_to_customer',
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

  @Column({
    name: 'qris_mode',
    type: 'varchar',
    length: 32,
    default: QrisMode.MANUAL_PROOF,
  })
  qrisMode!: QrisMode;

  @Column({
    name: 'midtrans_credential_mode',
    type: 'varchar',
    length: 32,
    default: MidtransCredentialMode.PLATFORM,
  })
  midtransCredentialMode!: MidtransCredentialMode;

  @Column({
    name: 'midtrans_server_key',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  midtransServerKey!: string | null;

  @Column({
    name: 'midtrans_client_key',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  midtransClientKey!: string | null;

  @Column({
    name: 'midtrans_is_production',
    type: 'boolean',
    default: false,
  })
  midtransIsProduction!: boolean;

  @Column({
    name: 'qris_mdr_handling',
    type: 'varchar',
    length: 32,
    default: QrisMdrHandling.ABSORB,
  })
  qrisMdrHandling!: QrisMdrHandling;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
