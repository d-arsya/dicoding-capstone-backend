import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { OrderStatus } from './order.entity.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

export enum OrderHistoryActor {
  CUSTOMER = 'customer',
  SYSTEM = 'system',
  STAFF = 'staff',
}

@Entity({ name: 'order_status_history' })
export class OrderStatusHistoryEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @Column({
    name: 'from_status',
    type: 'enum',
    enum: OrderStatus,
    enumName: 'order_status',
    nullable: true,
  })
  fromStatus!: OrderStatus | null;

  @Column({
    name: 'to_status',
    type: 'enum',
    enum: OrderStatus,
    enumName: 'order_status',
  })
  toStatus!: OrderStatus;

  @Column({
    name: 'actor_kind',
    type: 'enum',
    enum: OrderHistoryActor,
    enumName: 'order_history_actor',
  })
  actorKind!: OrderHistoryActor;

  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 120, nullable: true })
  requestId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
