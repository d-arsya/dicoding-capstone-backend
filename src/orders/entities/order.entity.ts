import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

export enum OrderStatus {
  PENDING_PAYMENT = 'pending_payment',
  PAID = 'paid',
  PROCESSING = 'processing',
  READY = 'ready',
  DELIVERED = 'delivered',
  EXPIRED = 'expired',
  VOIDED = 'voided',
}

export enum OrderSource {
  CUSTOMER = 'customer',
  CASHIER = 'cashier',
}

export enum OrderPaymentMethod {
  CASH = 'cash',
  QRIS = 'qris',
}

export enum OrderPaymentStatus {
  PENDING_PAYMENT = 'pending_payment',
  PENDING_PROOF = 'pending_proof',
  PENDING_VERIFICATION = 'pending_verification',
  REJECTED = 'rejected',
  PAID = 'paid',
  EXPIRED = 'expired',
  VOIDED = 'voided',
}

@Entity({ name: 'orders' })
export class OrderEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'table_id', type: 'uuid' })
  tableId!: string;

  @Column({ name: 'table_code_snapshot', type: 'varchar', length: 40 })
  tableCodeSnapshot!: string;

  @Column({ name: 'table_name_snapshot', type: 'varchar', length: 120 })
  tableNameSnapshot!: string;

  @Column({ name: 'public_token', type: 'varchar', length: 128, unique: true })
  publicToken!: string;

  @Column({
    name: 'customer_name',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  customerName!: string | null;

  @Column({ name: 'customer_phone', type: 'varchar', length: 20 })
  customerPhone!: string;

  @Column({
    type: 'enum',
    enum: OrderSource,
    enumName: 'order_source',
    default: OrderSource.CUSTOMER,
  })
  source!: OrderSource;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy!: string | null;

  @Column({ name: 'source_order_id', type: 'uuid', nullable: true })
  sourceOrderId!: string | null;

  /** Sesi chat asal pesanan, untuk metrik chatbot; tidak dikirim ke klien. */
  @Column({ name: 'chat_session_id', type: 'uuid', nullable: true })
  chatSessionId!: string | null;

  /** Id sesi tab halaman menu untuk membandingkan kelompok rekomendasi dan holdout. */
  @Column({
    name: 'recommendation_session',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  recommendationSession!: string | null;

  @Column({ type: 'enum', enum: OrderStatus, enumName: 'order_status' })
  status!: OrderStatus;

  @Column({
    name: 'payment_method',
    type: 'enum',
    enum: OrderPaymentMethod,
    enumName: 'order_payment_method',
  })
  paymentMethod!: OrderPaymentMethod;

  @Column({
    name: 'payment_status',
    type: 'enum',
    enum: OrderPaymentStatus,
    enumName: 'order_payment_status',
  })
  paymentStatus!: OrderPaymentStatus;

  @Column({ name: 'invoice_date', type: 'date' })
  invoiceDate!: string;

  @Column({ name: 'invoice_number', type: 'varchar', length: 32, unique: true })
  invoiceNumber!: string;

  @Column({ type: 'bigint', transformer: safeIntegerTransformer })
  subtotal!: number;

  @Column({ name: 'tax_rate_bps', type: 'integer' })
  taxRateBps!: number;

  @Column({
    name: 'tax_amount',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  taxAmount!: number;

  @Column({
    name: 'grand_total',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  grandTotal!: number;

  @Column({
    name: 'actual_hpp',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  actualHpp!: number | null;

  @Column({ name: 'hpp_complete', type: 'boolean', nullable: true })
  hppComplete!: boolean | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'paid_by', type: 'uuid', nullable: true })
  paidBy!: string | null;

  @Column({ name: 'voided_at', type: 'timestamptz', nullable: true })
  voidedAt!: Date | null;

  @Column({ name: 'voided_by', type: 'uuid', nullable: true })
  voidedBy!: string | null;

  @Column({ name: 'void_authorized_by', type: 'uuid', nullable: true })
  voidAuthorizedBy!: string | null;

  @Column({ name: 'void_reason', type: 'varchar', length: 200, nullable: true })
  voidReason!: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
