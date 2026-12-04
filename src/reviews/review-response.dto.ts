import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ReviewAiStatus,
  ReviewSentimentLabel,
  ReviewTag,
} from './entities/review.entity.js';

export class PublicReviewResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  orderId!: string;

  @ApiProperty({ minimum: 1, maximum: 5 })
  rating!: number;

  @ApiProperty({ enum: ReviewTag, isArray: true })
  tags!: ReviewTag[];

  @ApiPropertyOptional({ type: String, nullable: true })
  comment!: string | null;

  @ApiProperty()
  createdAt!: string;
}

export class PublicOrderReviewLookupResponseDto {
  @ApiPropertyOptional({ type: () => PublicReviewResponseDto, nullable: true })
  review!: PublicReviewResponseDto | null;
}

export class ReviewItemResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  orderId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  invoiceNumber!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  tableCode!: string | null;

  @ApiProperty({ minimum: 1, maximum: 5 })
  rating!: number;

  @ApiProperty({ enum: ReviewTag, isArray: true })
  tags!: ReviewTag[];

  @ApiPropertyOptional({ type: String, nullable: true })
  comment!: string | null;

  @ApiPropertyOptional({ enum: ReviewSentimentLabel, nullable: true })
  effectiveSentiment!: ReviewSentimentLabel | null;

  @ApiPropertyOptional({ enum: ReviewSentimentLabel, nullable: true })
  aiSentiment!: ReviewSentimentLabel | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  aiProbPositive!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  aiConfidence!: number | null;

  @ApiProperty()
  aiNeedsReview!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  aiModelVersion!: string | null;

  @ApiProperty({ enum: ReviewAiStatus })
  aiStatus!: ReviewAiStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  aiScoredAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  aiError!: string | null;

  @ApiPropertyOptional({ enum: ReviewSentimentLabel, nullable: true })
  manualSentiment!: ReviewSentimentLabel | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  manualLabeledBy!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  manualLabeledAt!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class ReviewSummaryResponseDto {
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
  manualLabeledCount!: number;
}

export class ReviewExportRowDto {
  @ApiProperty()
  reviewId!: string;

  @ApiProperty()
  rating!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  comment!: string | null;

  @ApiProperty({ enum: ReviewSentimentLabel })
  manualSentiment!: ReviewSentimentLabel;

  @ApiPropertyOptional({ enum: ReviewSentimentLabel, nullable: true })
  aiSentiment!: ReviewSentimentLabel | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  aiProbPositive!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  aiModelVersion!: string | null;

  @ApiProperty()
  manualLabeledAt!: string;
}
