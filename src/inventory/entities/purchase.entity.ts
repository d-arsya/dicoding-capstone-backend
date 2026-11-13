import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

export enum PurchaseStatus {
  DRAFT = 'draft',
  RECEIVED = 'received',
  CANCELLED = 'cancelled',
}

@Entity({ name: 'purchases' })
export class PurchaseEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ type: 'enum', enum: PurchaseStatus, enumName: 'purchase_status' })
  status!: PurchaseStatus;

  @Column({ name: 'purchased_on', type: 'date' })
  purchasedOn!: string;

  @Column({
    name: 'supplier_name',
    type: 'varchar',
    length: 160,
    nullable: true,
  })
  supplierName!: string | null;

  @Column({
    name: 'reference_number',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  referenceNumber!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy!: string;

  @Column({ name: 'received_by', type: 'uuid', nullable: true })
  receivedBy!: string | null;

  @Column({ name: 'received_at', type: 'timestamptz', nullable: true })
  receivedAt!: Date | null;

  @Column({ name: 'recorded_received_at', type: 'timestamptz', nullable: true })
  recordedReceivedAt!: Date | null;

  @Column({ name: 'cancelled_by', type: 'uuid', nullable: true })
  cancelledBy!: string | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({
    name: 'receive_idempotency_key',
    type: 'uuid',
    nullable: true,
    unique: true,
  })
  receiveIdempotencyKey!: string | null;

  @Column({
    name: 'receive_request_hash',
    type: 'char',
    length: 64,
    nullable: true,
  })
  receiveRequestHash!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
