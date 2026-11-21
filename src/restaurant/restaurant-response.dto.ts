import { ApiProperty } from '@nestjs/swagger';
import { ApiMetaDto } from '../common/api-response.dto.js';
import { QrisInstructionResponseDto } from './qris-response.dto.js';

export class TaxRateResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 1100 }) rateBps!: number;
  @ApiProperty({ example: '2026-11-10T00:00:00.000Z' }) effectiveFrom!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: string | null;
}

export class RestaurantConfigResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Banyu Bening Resto' }) name!: string;
  @ApiProperty({ example: 'Salatiga' }) city!: string;
  @ApiProperty({ example: 'Asia/Jakarta' }) timezone!: string;
  @ApiProperty({ example: 'https://banyubening.vercel.app/menu' })
  qrBaseUrl!: string;
  @ApiProperty({ example: 15, minimum: 5, maximum: 120 })
  orderExpiryMinutes!: number;
  @ApiProperty() chatbotEnabled!: boolean;
  @ApiProperty({ maxLength: 4000 }) chatbotKnowledge!: string;
  @ApiProperty({ type: QrisInstructionResponseDto, nullable: true })
  qris!: QrisInstructionResponseDto | null;
  @ApiProperty({ type: TaxRateResponseDto, nullable: true })
  activeTaxRate!: TaxRateResponseDto | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

export class TaxRateListResponseDto {
  @ApiProperty({ type: [TaxRateResponseDto] }) data!: TaxRateResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}
