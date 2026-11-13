import { Column, Entity, PrimaryColumn } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'order_item_options' })
export class OrderItemOptionEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'order_item_id', type: 'uuid' })
  orderItemId!: string;

  @Column({ name: 'option_group_id', type: 'uuid' })
  optionGroupId!: string;

  @Column({ name: 'option_choice_id', type: 'uuid' })
  optionChoiceId!: string;

  @Column({ name: 'group_name_snapshot', type: 'varchar', length: 120 })
  groupNameSnapshot!: string;

  @Column({ name: 'choice_name_snapshot', type: 'varchar', length: 120 })
  choiceNameSnapshot!: string;

  @Column({
    name: 'price_delta',
    type: 'bigint',
    transformer: safeIntegerTransformer,
    default: 0,
  })
  priceDelta!: number;

  @Column({ name: 'sort_order', type: 'smallint' })
  sortOrder!: number;
}
