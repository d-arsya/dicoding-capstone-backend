import { ApiProperty } from '@nestjs/swagger';

export class MenuImageUploadResponseDto {
  @ApiProperty() storageKey!: string;
  @ApiProperty({ format: 'uri' }) uploadUrl!: string;
  @ApiProperty({ example: 'PUT' }) method!: string;
  @ApiProperty({ type: Object }) headers!: Record<string, string>;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}
