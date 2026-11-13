import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'stock_ledger_entries' })
export class StockLedgerEntryEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'ingredient_id', type: 'uuid' })
  ingredientId!: string;

  @Column({ name: 'batch_id', type: 'uuid' })
  batchId!: string;

  @Column({ name: 'movement_type', type: 'varchar', length: 48 })
  movementType!: string;

  @Column({
    name: 'quantity_delta',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  quantityDelta!: number;

  @Column({
    name: 'cost_delta',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  costDelta!: number;

  @Column({ name: 'source_type', type: 'varchar', length: 48 })
  sourceType!: string;

  @Column({ name: 'source_id', type: 'uuid' })
  sourceId!: string;

  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId!: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 120, nullable: true })
  requestId!: string | null;

  @Column({ name: 'effective_at', type: 'timestamptz' })
  effectiveAt!: Date;

  @CreateDateColumn({ name: 'recorded_at', type: 'timestamptz' })
  recordedAt!: Date;
}
