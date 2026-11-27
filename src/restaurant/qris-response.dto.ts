import { ApiProperty } from '@nestjs/swagger';

export class QrisInstructionResponseDto {
  @ApiProperty({ enum: ['manual_proof', 'midtrans'], default: 'manual_proof' })
  mode!: string;

  @ApiProperty({ format: 'uri' }) qrisUrl!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty() payload!: string;
  @ApiProperty({ type: Number, nullable: true, example: 350 })
  mdrFee?: number | null;
}

export class QrisImageUploadResponseDto {
  @ApiProperty()
  storageKey!: string;

  @ApiProperty({ format: 'uri' })
  uploadUrl!: string;

  @ApiProperty({ example: 'PUT' })
  method!: string;

  @ApiProperty({ type: Object })
  headers!: Record<string, string>;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}
