import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import { OrderPaymentStatus } from './order.entity.js';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'payment_status_history' })
export class PaymentStatusHistoryEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'payment_id', type: 'uuid' })
  paymentId!: string;

  @Column({
    name: 'from_status',
    type: 'enum',
    enum: OrderPaymentStatus,
    enumName: 'order_payment_status',
    nullable: true,
  })
  fromStatus!: OrderPaymentStatus | null;

  @Column({
    name: 'to_status',
    type: 'enum',
    enum: OrderPaymentStatus,
    enumName: 'order_payment_status',
  })
  toStatus!: OrderPaymentStatus;

  @Column({ name: 'actor_kind', type: 'varchar', length: 32 })
  actorKind!: 'customer' | 'system' | 'staff';

  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId!: string | null;

  @Column({ name: 'reason', type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 120, nullable: true })
  requestId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
