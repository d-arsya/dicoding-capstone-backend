import { ApiProperty } from '@nestjs/swagger';

export class ChatSessionResponseDto {
  @ApiProperty({ description: 'JWT ES256 untuk layanan chatbot' })
  token!: string;
  @ApiProperty({ format: 'uuid' }) sessionId!: string;
  @ApiProperty() expiresAt!: string;
}

export class ChatHistoryMessageDto {
  @ApiProperty({ enum: ['pengguna', 'asisten'] })
  peran!: 'pengguna' | 'asisten';
  @ApiProperty()
  teks!: string;
  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        judul: { type: 'string' },
        menuItemIds: { type: 'array', items: { type: 'string' } },
      },
    },
  })
  kartu!: Array<{ judul: string; menuItemIds: string[] }>;
}

export class ChatHistoryResponseDto {
  @ApiProperty({ type: [ChatHistoryMessageDto] })
  pesan!: ChatHistoryMessageDto[];
}

export class ChatbotOptionChoiceDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ example: 2000 }) priceDelta!: number;
}

export class ChatbotOptionGroupDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() minSelections!: number;
  @ApiProperty() maxSelections!: number;
  @ApiProperty({ type: [ChatbotOptionChoiceDto] })
  choices!: ChatbotOptionChoiceDto[];
}

export class ChatbotMenuItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ example: 25000 }) price!: number;
  @ApiProperty() effectiveAvailable!: boolean;
  @ApiProperty({ type: [ChatbotOptionGroupDto] })
  optionGroups!: ChatbotOptionGroupDto[];
}

export class ChatbotCategoryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: [ChatbotMenuItemDto] }) items!: ChatbotMenuItemDto[];
}

export class ChatbotTenantDto {
  @ApiProperty() name!: string;
  @ApiProperty() city!: string;
  @ApiProperty() timezone!: string;
  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        method: { type: 'string', enum: ['cash', 'qris'] },
        enabled: { type: 'boolean' },
      },
    },
  })
  paymentMethods!: Array<{ method: 'cash' | 'qris'; enabled: boolean }>;
  @ApiProperty() priceIncludesTax!: false;
  @ApiProperty({ example: 1100 }) taxRateBps!: number;
  @ApiProperty({ description: 'Jam buka, kebijakan, dan FAQ tenant' })
  knowledge!: string;
}

export class ChatbotTableDto {
  @ApiProperty({ example: 'M01' }) code!: string;
  @ApiProperty({ example: 'Meja 01' }) name!: string;
}

export class ChatbotContextResponseDto {
  @ApiProperty() generatedAt!: string;
  @ApiProperty({ type: ChatbotTenantDto }) tenant!: ChatbotTenantDto;
  @ApiProperty({ type: ChatbotTableDto }) table!: ChatbotTableDto;
  @ApiProperty({ type: [ChatbotCategoryDto] })
  categories!: ChatbotCategoryDto[];
  @ApiProperty({
    type: [String],
    description:
      'Id menu terlaris 30 hari yang tersedia; kosong bila data belum cukup',
  })
  bestSellers!: string[];
}
