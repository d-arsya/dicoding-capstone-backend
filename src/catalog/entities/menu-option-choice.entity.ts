import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'menu_option_choices' })
export class MenuOptionChoiceEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'group_id', type: 'uuid' })
  groupId!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({
    name: 'price_delta',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    default: 0,
  })
  priceDelta!: number;

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  sortOrder!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
