import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'invoice_counters' })
export class InvoiceCounterEntity {
  @PrimaryColumn({ name: 'invoice_date', type: 'date' })
  invoiceDate!: string;

  @Column({ name: 'last_value', type: 'integer', default: 0 })
  lastValue!: number;
}
