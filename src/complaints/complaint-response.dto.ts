import { ApiProperty } from '@nestjs/swagger';
import {
  ChatComplaintCategory,
  ChatComplaintStatus,
} from './entities/chat-complaint.entity.js';

export class ReportComplaintsResponseDto {
  @ApiProperty({ description: 'Keluhan baru yang tersimpan (retry = 0)' })
  created!: number;
}

/** Untuk layar kasir: tanpa ringkasan keluhan. */
export class ActiveComplaintDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Meja 07' }) tableName!: string;
  @ApiProperty({ enum: ChatComplaintCategory })
  category!: ChatComplaintCategory;
  @ApiProperty() createdAt!: string;
}

export class ActiveComplaintsResponseDto {
  @ApiProperty({ type: [ActiveComplaintDto] }) items!: ActiveComplaintDto[];
}

export class HandledComplaintDto extends ActiveComplaintDto {
  @ApiProperty({ enum: ChatComplaintStatus }) status!: ChatComplaintStatus;
  @ApiProperty({ type: String, nullable: true }) handledAt!: string | null;
}

/** Untuk Owner dan Admin tenant. */
export class ComplaintHistoryItemDto extends HandledComplaintDto {
  @ApiProperty({ maxLength: 140 }) summary!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Nama staf' })
  handledByName!: string | null;
}

export class ComplaintCategoryCountsDto {
  @ApiProperty() lama!: number;
  @ApiProperty() salah_pesanan!: number;
  @ApiProperty() kualitas_makanan!: number;
  @ApiProperty() pelayanan!: number;
  @ApiProperty() lainnya!: number;
}

export class ComplaintSummaryResponseDto {
  @ApiProperty({ example: '2026-11-25' }) from!: string;
  @ApiProperty({ example: '2026-12-01' }) to!: string;
  @ApiProperty({ example: 'Asia/Jakarta' }) timezone!: string;
  @ApiProperty() total!: number;
  @ApiProperty() active!: number;
  @ApiProperty({ type: ComplaintCategoryCountsDto })
  byCategory!: ComplaintCategoryCountsDto;
}
