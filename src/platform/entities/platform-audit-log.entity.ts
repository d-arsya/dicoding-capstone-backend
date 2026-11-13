import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

@Entity({ name: 'platform_audit_logs' })
@Index('IX_platform_audit_logs_tenant_created', [
  'targetTenantId',
  'createdAt',
  'id',
])
export class PlatformAuditLogEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'operator_email', type: 'varchar', length: 320 })
  operatorEmail!: string;

  @Column({ type: 'varchar', length: 80 })
  action!: string;

  @Column({ name: 'target_tenant_id', type: 'uuid', nullable: true })
  targetTenantId!: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 120, nullable: true })
  requestId!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  metadata!: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
