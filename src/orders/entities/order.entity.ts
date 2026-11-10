import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';

export enum OrderStatus {
  PENDING_PAYMENT = 'pending_payment',
  EXPIRED = 'expired',
}

export enum OrderPaymentMethod {
  CASH = 'cash',
  QRIS = 'qris',
}

export enum OrderPaymentStatus {
  PENDING_PAYMENT = 'pending_payment',
  PENDING_PROOF = 'pending_proof',
  EXPIRED = 'expired',
}

@Entity({ name: 'orders' })
export class OrderEntity {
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

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
