import { ApiProperty } from '@nestjs/swagger';

export class QrisInstructionResponseDto {
  @ApiProperty({ format: 'uri' }) qrisUrl!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty() payload!: string;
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
