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

export class AssistantIntentCountsDto {
  @ApiProperty() pemesanan!: number;
  @ApiProperty() tanya_menu!: number;
  @ApiProperty() info_resto!: number;
  @ApiProperty() keluhan!: number;
  @ApiProperty() sapaan_penutup!: number;
  @ApiProperty() di_luar_topik!: number;
  @ApiProperty({ description: 'Pesan pelanggan yang belum diberi label' })
  belum_berlabel!: number;
}

export class AssistantIntentDayDto {
  @ApiProperty({ example: '2026-11-23' }) date!: string;
  @ApiProperty({ type: AssistantIntentCountsDto })
  counts!: AssistantIntentCountsDto;
}

export class AssistantIntentSourceDto {
  @ApiProperty({ description: 'Dari tool yang dipanggil asisten' })
  aturan!: number;
  @ApiProperty() model!: number;
  @ApiProperty() llm!: number;
}

export class AssistantIntentHealthDto {
  @ApiProperty({ type: AssistantIntentSourceDto })
  bySource!: AssistantIntentSourceDto;
  @ApiProperty({
    type: [Number],
    description: 'Pesan berlabel model per kelompok keyakinan 0-0,1 ... 0,9-1',
  })
  modelConfidence!: number[];
  @ApiProperty({ description: 'Contoh antrean yang punya label model dan LLM' })
  llmChecked!: number;
  @ApiProperty() modelLlmDisagreed!: number;
  @ApiProperty() tokensIn!: number;
  @ApiProperty() tokensOut!: number;
  @ApiProperty({ description: 'Biaya pelabelan, terpisah dari biaya chat' })
  costUsd!: number;
}

export class AssistantUnansweredDto {
  @ApiProperty() total!: number;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    description:
      'Per topik info restoran, atau per label untuk pertanyaan lain',
  })
  byKey!: Record<string, number>;
}

export class AssistantMenuQuestionsDto {
  @ApiProperty({ description: 'Sesi dengan minimal satu pertanyaan menu' })
  sessions!: number;
  @ApiProperty({ description: 'Jumlah dipotong di 5000 sesi' })
  truncated!: boolean;
  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Sesi itu yang berakhir dengan pesanan; null di laporan agregat',
  })
  withOrder!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Basis poin' })
  conversionBps!: number | null;
}

export class AssistantIntentsDto {
  @ApiProperty({ example: 'v1' }) version!: string;
  @ApiProperty({ description: 'Tampilkan tanda beta sampai validasi selesai' })
  beta!: boolean;
  @ApiProperty({ type: AssistantIntentCountsDto })
  byIntent!: AssistantIntentCountsDto;
  @ApiProperty({ type: [AssistantIntentDayDto] })
  daily!: AssistantIntentDayDto[];
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    nullable: true,
    description:
      'Pesan yang memuat label ini sebagai label utama atau label kedua',
  })
  byIntentAny!: Record<string, number> | null;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    nullable: true,
    description:
      'Topik pertanyaan info restoran: jam_buka, wifi, pembayaran, reservasi, promo, fasilitas, kebijakan, lokasi, lainnya',
  })
  infoTopics!: Record<string, number> | null;
  @ApiProperty({ type: AssistantUnansweredDto, nullable: true })
  unanswered!: AssistantUnansweredDto | null;
  @ApiProperty({ type: AssistantMenuQuestionsDto, nullable: true })
  menuQuestions!: AssistantMenuQuestionsDto | null;
  @ApiProperty({
    type: AssistantIntentHealthDto,
    required: false,
    description: 'Hanya pada endpoint Platform Admin',
  })
  health?: AssistantIntentHealthDto;
}

export class RecommendationFunnelDto {
  @ApiProperty({
    enum: ['keranjang', 'menu', 'chat', 'chat_tambahan', 'kasir'],
  })
  surface!: string;
  @ApiProperty() source!: string;
  @ApiProperty() tampil!: number;
  @ApiProperty() klik!: number;
  @ApiProperty() tambah!: number;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Basis poin tambah/tampil',
  })
  addRateBps!: number | null;
}

export class RecommendationGroupDto {
  @ApiProperty() orders!: number;
  @ApiProperty({ type: Number, nullable: true }) itemsPerOrder!: number | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Subtotal rata-rata',
  })
  orderValue!: number | null;
}

export class RecommendationDifferenceDto {
  @ApiProperty() value!: number;
  @ApiProperty({ description: 'Batas bawah selang kepercayaan 95%' })
  ciLow!: number;
  @ApiProperty({ description: 'Batas atas selang kepercayaan 95%' })
  ciHigh!: number;
}

export class RecommendationComparisonDto {
  @ApiProperty() minOrdersPerGroup!: number;
  @ApiProperty({ description: 'Kedua kelompok sudah mencapai jumlah minimal' })
  enough!: boolean;
  @ApiProperty({ type: RecommendationGroupDto })
  recommended!: RecommendationGroupDto;
  @ApiProperty({ type: RecommendationGroupDto })
  holdout!: RecommendationGroupDto;
  @ApiProperty({ type: RecommendationDifferenceDto, nullable: true })
  itemsPerOrderDiff!: RecommendationDifferenceDto | null;
  @ApiProperty({ type: RecommendationDifferenceDto, nullable: true })
  orderValueDiff!: RecommendationDifferenceDto | null;
}

export class RecommendationAttributionDto {
  @ApiProperty({
    description: 'Baris pesanan yang ditambahkan dari rekomendasi',
  })
  lines!: number;
  @ApiProperty({ description: 'Total rupiah baris tersebut' }) revenue!: number;
}

export class RecommendationReportDto {
  @ApiProperty() served!: number;
  @ApiProperty() holdoutServed!: number;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Basis poin daftar dari cadangan',
  })
  fallbackBps!: number | null;
  @ApiProperty({ type: [RecommendationFunnelDto] })
  funnel!: RecommendationFunnelDto[];
  @ApiProperty({ type: RecommendationAttributionDto })
  attributed!: RecommendationAttributionDto;
  @ApiProperty({ type: RecommendationComparisonDto })
  comparison!: RecommendationComparisonDto;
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
  @ApiProperty({
    type: AssistantIntentsDto,
    nullable: true,
    description:
      'Distribusi intent (beta); null bila layanan AI belum mengirim',
  })
  intents!: AssistantIntentsDto | null;
  @ApiProperty({ type: RecommendationReportDto, nullable: true })
  recommendations!: RecommendationReportDto | null;
}

export class PlatformAssistantTenantDto extends AssistantReportTotalsDto {
  @ApiProperty({ format: 'uuid' }) tenantId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() chatbotEnabled!: boolean;
  @ApiProperty({ description: 'Keluhan chat pada periode ini' })
  complaints!: number;
  @ApiProperty({
    type: () => RecommendationCoPurchaseStatusDto,
    nullable: true,
    description: 'Ambang pembelian bersama (90 hari terakhir)',
  })
  coPurchase!: RecommendationCoPurchaseStatusDto | null;
}

export class RecommendationCoPurchaseStatusDto {
  @ApiProperty({ description: 'Pesanan berisi minimal 2 menu, 90 hari' })
  multiItemOrders!: number;
  @ApiProperty() threshold!: number;
  @ApiProperty({ description: 'Pembelian bersama sudah dipakai mesin' })
  active!: boolean;
}

export class PlatformComplaintCategoryCountsDto {
  @ApiProperty() lama!: number;
  @ApiProperty() salah_pesanan!: number;
  @ApiProperty() kualitas_makanan!: number;
  @ApiProperty() pelayanan!: number;
  @ApiProperty() lainnya!: number;
}

/** Angka saja: ringkasan keluhan tidak pernah dikirim ke Platform Admin. */
export class PlatformComplaintsDto {
  @ApiProperty() total!: number;
  @ApiProperty({ description: 'Belum ditangani' }) active!: number;
  @ApiProperty({ type: PlatformComplaintCategoryCountsDto })
  byCategory!: PlatformComplaintCategoryCountsDto;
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
  @ApiProperty({ type: AssistantIntentsDto, nullable: true })
  intents!: AssistantIntentsDto | null;
  @ApiProperty({ type: PlatformComplaintsDto, description: 'Hari UTC' })
  complaints!: PlatformComplaintsDto;
  @ApiProperty({
    type: RecommendationReportDto,
    nullable: true,
    description: 'Agregat semua tenant aktif, hari UTC',
  })
  recommendations!: RecommendationReportDto | null;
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
