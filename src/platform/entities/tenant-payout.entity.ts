import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';

@Entity({ name: 'tenant_payouts' })
@Index('IX_tenant_payouts_tenant_date', ['tenantId', 'transferDate', 'id'])
@Index('IX_tenant_payouts_tenant_created', ['tenantId', 'createdAt', 'id'])
export class TenantPayoutEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({
    name: 'transfer_amount',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  transferAmount!: number;

  @Column({
    name: 'disbursement_fee',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    default: 0,
  })
  disbursementFee!: number;

  @Column({
    name: 'total_deducted',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  totalDeducted!: number;

  @Column({ name: 'transfer_date', type: 'date' })
  transferDate!: string;

  @Column({ name: 'proof_storage_key', type: 'varchar', length: 255 })
  proofStorageKey!: string;

  @Column({ name: 'bank_name', type: 'varchar', length: 50 })
  bankName!: string;

  @Column({ name: 'account_number', type: 'varchar', length: 50 })
  accountNumber!: string;

  @Column({ name: 'account_holder_name', type: 'varchar', length: 120 })
  accountHolderName!: string;

  @Column({
    name: 'reference_number',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  referenceNumber!: string | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
