import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';
import { OrderPaymentMethod, OrderPaymentStatus } from './order.entity.js';

export enum PaymentProvider {
  MANUAL = 'manual',
  MIDTRANS = 'midtrans',
}

@Entity({ name: 'payments' })
export class PaymentEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid', unique: true })
  orderId!: string;

  @Column({ name: 'shift_id', type: 'uuid', nullable: true })
  shiftId!: string | null;

  @Column({
    type: 'enum',
    enum: OrderPaymentMethod,
    enumName: 'order_payment_method',
  })
  method!: OrderPaymentMethod;

  @Column({
    type: 'enum',
    enum: OrderPaymentStatus,
    enumName: 'order_payment_status',
  })
  status!: OrderPaymentStatus;

  @Column({ type: 'bigint', transformer: safeIntegerTransformer })
  amount!: number;

  @Column({ name: 'verified_by', type: 'uuid', nullable: true })
  verifiedBy!: string | null;

  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt!: Date | null;

  @Column({
    name: 'external_verification_confirmed',
    type: 'boolean',
    default: false,
  })
  externalVerificationConfirmed!: boolean;

  @Column({
    name: 'external_reference',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  externalReference!: string | null;

  @Column({
    name: 'payment_provider',
    type: 'varchar',
    length: 32,
    default: PaymentProvider.MANUAL,
  })
  paymentProvider!: PaymentProvider;

  @Column({
    name: 'provider_transaction_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  providerTransactionId!: string | null;

  @Column({
    name: 'provider_qr_url',
    type: 'text',
    nullable: true,
  })
  providerQrUrl!: string | null;

  @Column({
    name: 'provider_qr_payload',
    type: 'text',
    nullable: true,
  })
  providerQrPayload!: string | null;

  @Column({
    name: 'provider_status',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  providerStatus!: string | null;

  @Column({
    name: 'mdr_fee_amount',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    default: 0,
  })
  mdrFeeAmount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
