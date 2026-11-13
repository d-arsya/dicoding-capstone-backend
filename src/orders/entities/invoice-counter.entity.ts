import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'invoice_counters' })
export class InvoiceCounterEntity {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @PrimaryColumn({ name: 'invoice_date', type: 'date' })
  invoiceDate!: string;

  @Column({ name: 'last_value', type: 'integer', default: 0 })
  lastValue!: number;
}
