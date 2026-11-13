import { Column } from 'typeorm';

export abstract class TenantOwnedEntity {
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;
}
