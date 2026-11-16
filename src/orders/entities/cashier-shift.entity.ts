import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'cashier_shifts' })
@Index('UQ_cashier_shifts_tenant_open', ['tenantId'], {
  unique: true,
  where: '"closed_at" IS NULL',
})
export class CashierShiftEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'opened_by', type: 'uuid' })
  openedBy!: string;

  @Column({ name: 'closed_by', type: 'uuid', nullable: true })
  closedBy!: string | null;

  @Column({ name: 'opened_at', type: 'timestamptz' })
  openedAt!: Date;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt!: Date | null;

  @Column({
    name: 'opening_cash',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  openingCash!: number;

  @Column({
    name: 'counted_cash',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  countedCash!: number | null;

  @Column({
    name: 'cash_sales',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  cashSales!: number | null;

  @Column({
    name: 'qris_sales',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  qrisSales!: number | null;

  @Column({ name: 'transaction_count', type: 'integer', nullable: true })
  transactionCount!: number | null;

  @Column({
    name: 'expected_cash',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  expectedCash!: number | null;

  @Column({
    type: 'bigint',
    transformer: safeIntegerTransformer,
    nullable: true,
  })
  variance!: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
