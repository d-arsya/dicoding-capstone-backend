import { ApiProperty } from '@nestjs/swagger';
import { ApiMetaDto } from '../common/api-response.dto.js';

export class TableResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'M01' }) code!: string;
  @ApiProperty({ example: 'Meja 01' }) name!: string;
  @ApiProperty({ example: 'https://banyubening.vercel.app/menu/abc' })
  orderingUrl!: string;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() isActive!: boolean;
}

export class TableListResponseDto {
  @ApiProperty({ type: [TableResponseDto] }) data!: TableResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class PublicTableResponseDto {
  @ApiProperty({ example: 'M01' }) code!: string;
  @ApiProperty({ example: 'Meja 01' }) name!: string;
  @ApiProperty() restaurantName!: string;
  @ApiProperty() city!: string;
  @ApiProperty() timezone!: string;
}
