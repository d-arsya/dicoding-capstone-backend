import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type {
  Closure,
  HALAL_STATUSES,
  RESTAURANT_FACILITIES,
  WeeklyHours,
} from '../restaurant.schemas.js';

export type HalalStatus = (typeof HALAL_STATUSES)[number];
export type RestaurantFacility = (typeof RESTAURANT_FACILITIES)[number];

/** Info restoran terstruktur untuk chatbot; satu baris per tenant. */
@Entity({ name: 'restaurant_info' })
export class RestaurantInfoEntity {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'weekly_hours', type: 'jsonb', default: () => "'{}'" })
  weeklyHours!: WeeklyHours;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  closures!: Closure[];

  @Column({ name: 'wifi_ssid', type: 'varchar', length: 64, nullable: true })
  wifiSsid!: string | null;

  @Column({
    name: 'wifi_password',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  wifiPassword!: string | null;

  @Column({ name: 'wifi_password_hidden', type: 'boolean', default: false })
  wifiPasswordHidden!: boolean;

  @Column({ name: 'reservation_accepted', type: 'boolean', nullable: true })
  reservationAccepted!: boolean | null;

  @Column({
    name: 'reservation_contact',
    type: 'varchar',
    length: 40,
    nullable: true,
  })
  reservationContact!: string | null;

  @Column({
    name: 'reservation_note',
    type: 'varchar',
    length: 300,
    default: '',
  })
  reservationNote!: string;

  @Column({
    name: 'halal_status',
    type: 'enum',
    enum: ['yes', 'no', 'unknown'],
    enumName: 'restaurant_halal_status',
    default: 'unknown',
  })
  halalStatus!: HalalStatus;

  @Column({ name: 'takeaway_available', type: 'boolean', nullable: true })
  takeawayAvailable!: boolean | null;

  @Column({ name: 'outside_food_allowed', type: 'boolean', nullable: true })
  outsideFoodAllowed!: boolean | null;

  @Column({ name: 'policy_note', type: 'varchar', length: 300, default: '' })
  policyNote!: string;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  facilities!: RestaurantFacility[];

  @Column({ name: 'facility_note', type: 'varchar', length: 200, default: '' })
  facilityNote!: string;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy!: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
