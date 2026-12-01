import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

/** Sama dengan ComplaintCategory di layanan AI (app/chatbot/tools.py). */
export enum ChatComplaintCategory {
  LAMA = 'lama',
  SALAH_PESANAN = 'salah_pesanan',
  KUALITAS_MAKANAN = 'kualitas_makanan',
  PELAYANAN = 'pelayanan',
  LAINNYA = 'lainnya',
}

export enum ChatComplaintStatus {
  BARU = 'baru',
  DITANGANI = 'ditangani',
}

@Entity({ name: 'chat_complaints' })
export class ChatComplaintEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'table_id', type: 'uuid' })
  tableId!: string;

  @Column({ name: 'chat_session_id', type: 'uuid' })
  chatSessionId!: string;

  @Column({ name: 'client_message_id', type: 'uuid' })
  clientMessageId!: string;

  @Column({ type: 'smallint', default: 0 })
  position!: number;

  @Column({
    type: 'enum',
    enum: ChatComplaintCategory,
    enumName: 'chat_complaint_category',
  })
  category!: ChatComplaintCategory;

  @Column({ type: 'varchar', length: 140 })
  summary!: string;

  @Column({
    type: 'enum',
    enum: ChatComplaintStatus,
    enumName: 'chat_complaint_status',
    default: ChatComplaintStatus.BARU,
  })
  status!: ChatComplaintStatus;

  @Column({ name: 'handled_by', type: 'uuid', nullable: true })
  handledBy!: string | null;

  @Column({ name: 'handled_at', type: 'timestamptz', nullable: true })
  handledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
