import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  Unique,
} from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

export enum PaymentProofStatus {
  PENDING_VERIFICATION = 'pending_verification',
  ACCEPTED = 'accepted',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled',
}

export enum PaymentProofRejectionCode {
  UNREADABLE = 'unreadable',
  AMOUNT_MISMATCH = 'amount_mismatch',
  WRONG_RECIPIENT = 'wrong_recipient',
  DUPLICATE = 'duplicate',
  OTHER = 'other',
}

@Entity({ name: 'payment_proof_attempts' })
@Unique('UQ_payment_proof_attempts_payment_number', [
  'tenantId',
  'paymentId',
  'attemptNumber',
])
@Unique('UQ_payment_proof_attempts_storage_key', ['tenantId', 'storageKey'])
export class PaymentProofAttemptEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'payment_id', type: 'uuid' })
  paymentId!: string;

  @Column({ name: 'attempt_number', type: 'smallint' })
  attemptNumber!: number;

  @Column({ name: 'storage_key', type: 'varchar', length: 255 })
  storageKey!: string;

  @Column({ name: 'content_type', type: 'varchar', length: 80 })
  contentType!: string;

  @Column({ name: 'content_length', type: 'integer' })
  contentLength!: number;

  @Column({
    type: 'enum',
    enum: PaymentProofStatus,
    enumName: 'payment_proof_status',
  })
  status!: PaymentProofStatus;

  @Column({
    name: 'rejection_code',
    type: 'enum',
    enum: PaymentProofRejectionCode,
    enumName: 'payment_proof_rejection_code',
    nullable: true,
  })
  rejectionCode!: PaymentProofRejectionCode | null;

  @Column({
    name: 'rejection_note',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  rejectionNote!: string | null;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy!: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;

  @CreateDateColumn({ name: 'submitted_at', type: 'timestamptz' })
  submittedAt!: Date;
}
