import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

export enum StockOpnameStatus {
  COUNTING = 'counting',
  POSTED = 'posted',
  CANCELLED = 'cancelled',
}

export enum StockOpnameScope {
  FULL = 'full',
  SELECTED = 'selected',
}

@Entity({ name: 'stock_opnames' })
@Index('UQ_stock_opnames_tenant_active', ['tenantId'], {
  unique: true,
  where: `"status" = 'counting'`,
})
export class StockOpnameEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({
    type: 'enum',
    enum: StockOpnameStatus,
    enumName: 'stock_opname_status',
  })
  status!: StockOpnameStatus;

  @Column({
    type: 'enum',
    enum: StockOpnameScope,
    enumName: 'stock_opname_scope',
  })
  scope!: StockOpnameScope;

  @Column({ type: 'integer', default: 0 })
  revision!: number;

  @Column({ name: 'started_by', type: 'uuid' })
  startedBy!: string;

  @Column({ name: 'started_at', type: 'timestamptz' })
  startedAt!: Date;

  @Column({ name: 'posted_by', type: 'uuid', nullable: true })
  postedBy!: string | null;

  @Column({ name: 'posted_at', type: 'timestamptz', nullable: true })
  postedAt!: Date | null;

  @Column({ name: 'cancelled_by', type: 'uuid', nullable: true })
  cancelledBy!: string | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
