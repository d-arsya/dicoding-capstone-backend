import { ApiProperty } from '@nestjs/swagger';

export class AssistantReportPeriodDto {
  @ApiProperty({ example: '2026-11-17' }) from!: string;
  @ApiProperty({ example: '2026-11-23' }) to!: string;
  @ApiProperty({ example: 'Asia/Jakarta' }) timezone!: string;
}

export class AssistantReportTotalsDto {
  @ApiProperty({ description: 'Sesi dengan minimal satu pesan pelanggan' })
  conversations!: number;
  @ApiProperty({ description: 'Pesan pelanggan' }) messages!: number;
  @ApiProperty() quickReplyMessages!: number;
  @ApiProperty({ description: 'Item yang ditambahkan asisten ke keranjang' })
  itemsAdded!: number;
  @ApiProperty() failedTurns!: number;
  @ApiProperty() abortedTurns!: number;
  @ApiProperty({ type: Number, nullable: true }) firstTextP50Ms!: number | null;
  @ApiProperty({ type: Number, nullable: true }) firstTextP95Ms!: number | null;
  @ApiProperty({ type: Number, nullable: true }) turnP95Ms!: number | null;
  @ApiProperty() tokensIn!: number;
  @ApiProperty() tokensOut!: number;
  @ApiProperty({ description: 'Estimasi biaya LLM dalam USD' })
  costUsd!: number;
  @ApiProperty({ description: 'Sesi chat yang berakhir dengan pesanan' })
  sessionsWithOrder!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'Basis poin' })
  conversionBps!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Basis poin' })
  failureBps!: number | null;
}

export class AssistantReportDayDto {
  @ApiProperty({ example: '2026-11-23' }) date!: string;
  @ApiProperty() conversations!: number;
  @ApiProperty() messages!: number;
  @ApiProperty() itemsAdded!: number;
  @ApiProperty() costUsd!: number;
  @ApiProperty() sessionsWithOrder!: number;
}

export class ReportingAssistantResponseDto {
  @ApiProperty({ type: AssistantReportPeriodDto })
  period!: AssistantReportPeriodDto;
  @ApiProperty({ example: 30 }) retentionDays!: number;
  @ApiProperty() chatbotEnabled!: boolean;
  @ApiProperty({ type: AssistantReportTotalsDto })
  totals!: AssistantReportTotalsDto;
  @ApiProperty({ type: [AssistantReportDayDto] })
  daily!: AssistantReportDayDto[];
  @ApiProperty({
    type: [Number],
    description: 'Pesan pelanggan per jam lokal (24 nilai)',
  })
  hourly!: number[];
}

export class PlatformAssistantTenantDto extends AssistantReportTotalsDto {
  @ApiProperty({ format: 'uuid' }) tenantId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() chatbotEnabled!: boolean;
}

export class PlatformAssistantTotalsDto extends AssistantReportTotalsDto {
  @ApiProperty() tenants!: number;
  @ApiProperty() tenantsWithChatbot!: number;
}

export class PlatformAssistantPreviousDto {
  @ApiProperty({ example: '2026-11-10' }) from!: string;
  @ApiProperty({ example: '2026-11-16' }) to!: string;
  @ApiProperty() conversations!: number;
  @ApiProperty() messages!: number;
  @ApiProperty() itemsAdded!: number;
  @ApiProperty() sessionsWithOrder!: number;
  @ApiProperty({ type: Number, nullable: true }) conversionBps!: number | null;
  @ApiProperty() costUsd!: number;
  @ApiProperty({ type: Number, nullable: true }) failureBps!: number | null;
}

export class PlatformAssistantUsageResponseDto {
  @ApiProperty({ type: AssistantReportPeriodDto })
  period!: AssistantReportPeriodDto;
  @ApiProperty({ example: 30 }) retentionDays!: number;
  @ApiProperty({ type: PlatformAssistantTotalsDto })
  totals!: PlatformAssistantTotalsDto;
  @ApiProperty({
    type: PlatformAssistantPreviousDto,
    nullable: true,
    description:
      'Periode sebelumnya dengan panjang sama; null bila datanya sudah terhapus',
  })
  previous!: PlatformAssistantPreviousDto | null;
  @ApiProperty({ type: [AssistantReportDayDto], description: 'Hari UTC' })
  daily!: AssistantReportDayDto[];
  @ApiProperty({ type: [Number], description: 'Pesan per jam UTC (24 nilai)' })
  hourly!: number[];
  @ApiProperty({ type: [PlatformAssistantTenantDto] })
  tenants!: PlatformAssistantTenantDto[];
}

export class PlatformAssistantTenantRefDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
}

export class PlatformAssistantTenantResponseDto extends ReportingAssistantResponseDto {
  @ApiProperty({ type: PlatformAssistantTenantRefDto })
  tenant!: PlatformAssistantTenantRefDto;
}
