import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

@Entity({ name: 'menu_recipes' })
export class MenuRecipeEntity extends TenantOwnedEntity {
  @PrimaryColumn({ name: 'menu_item_id', type: 'uuid' })
  menuItemId!: string;

  @Column({ type: 'integer', default: 1 })
  revision!: number;

  @Column({ name: 'updated_by', type: 'uuid' })
  updatedBy!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
