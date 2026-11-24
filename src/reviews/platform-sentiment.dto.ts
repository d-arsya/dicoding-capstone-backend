import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PlatformSentimentModelHealthDto {
  @ApiProperty()
  configured!: boolean;

  @ApiProperty()
  ready!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  modelVersion!: string | null;
}

export class PlatformSentimentTotalsDto {
  @ApiProperty()
  totalReviews!: number;

  @ApiProperty()
  thisWeekReviews!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  averageRating!: number | null;

  @ApiProperty()
  positiveCount!: number;

  @ApiProperty()
  neutralCount!: number;

  @ApiProperty()
  negativeCount!: number;

  @ApiProperty()
  unscoredCount!: number;

  @ApiProperty()
  needsReviewCount!: number;

  @ApiProperty()
  failedCount!: number;

  @ApiProperty()
  manualLabeledCount!: number;

  @ApiProperty()
  overrideCount!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  overrideRate!: number | null;
}

export class PlatformSentimentVersionDto {
  @ApiProperty()
  modelVersion!: string;

  @ApiProperty()
  totalScored!: number;

  @ApiProperty()
  manualLabeledCount!: number;

  @ApiProperty()
  overrideCount!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  overrideRate!: number | null;
}

export class PlatformSentimentTenantRowDto {
  @ApiProperty()
  tenantId!: string;

  @ApiProperty()
  tenantName!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  totalReviews!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  averageRating!: number | null;

  @ApiProperty()
  positiveCount!: number;

  @ApiProperty()
  neutralCount!: number;

  @ApiProperty()
  negativeCount!: number;

  @ApiProperty()
  needsReviewCount!: number;

  @ApiProperty()
  failedCount!: number;

  @ApiProperty()
  manualLabeledCount!: number;

  @ApiProperty()
  overrideCount!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  overrideRate!: number | null;
}

export class PlatformSentimentOverviewResponseDto {
  @ApiProperty()
  days!: number;

  @ApiProperty({ type: PlatformSentimentModelHealthDto })
  modelHealth!: PlatformSentimentModelHealthDto;

  @ApiProperty({ type: PlatformSentimentTotalsDto })
  totals!: PlatformSentimentTotalsDto;

  @ApiProperty({ type: PlatformSentimentVersionDto, isArray: true })
  byModelVersion!: PlatformSentimentVersionDto[];

  @ApiProperty({ type: PlatformSentimentTenantRowDto, isArray: true })
  tenants!: PlatformSentimentTenantRowDto[];
}

export class PlatformSentimentRatingBucketDto {
  @ApiProperty()
  rating!: number;

  @ApiProperty()
  count!: number;
}

export class PlatformSentimentTenantDetailResponseDto {
  @ApiProperty()
  days!: number;

  @ApiProperty()
  tenantId!: string;

  @ApiProperty()
  tenantName!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty({ type: PlatformSentimentTotalsDto })
  totals!: PlatformSentimentTotalsDto;

  @ApiProperty({ type: PlatformSentimentRatingBucketDto, isArray: true })
  ratingDistribution!: PlatformSentimentRatingBucketDto[];

  @ApiProperty({ type: PlatformSentimentVersionDto, isArray: true })
  byModelVersion!: PlatformSentimentVersionDto[];
}

export class PlatformSentimentReloadResponseDto {
  @ApiProperty({ enum: ['reloaded'] })
  status!: 'reloaded';

  @ApiProperty()
  modelVersion!: string;

  @ApiProperty()
  source!: string;
}
