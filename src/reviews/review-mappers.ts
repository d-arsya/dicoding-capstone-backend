import type { ReviewEntity } from './entities/review.entity.js';
import type {
  PublicReviewResponseDto,
  ReviewExportRowDto,
  ReviewItemResponseDto,
} from './review-response.dto.js';

export interface ReviewOrderMeta {
  invoiceNumber: string | null;
  tableCode: string | null;
}

export function toPublicReviewDto(
  review: ReviewEntity,
): PublicReviewResponseDto {
  return {
    id: review.id,
    orderId: review.orderId,
    rating: review.rating,
    tags: review.tags ?? [],
    comment: review.comment,
    createdAt: review.createdAt.toISOString(),
  };
}

export function toReviewItemDto(
  review: ReviewEntity,
  orderMeta?: ReviewOrderMeta,
): ReviewItemResponseDto {
  return {
    id: review.id,
    orderId: review.orderId,
    invoiceNumber: orderMeta?.invoiceNumber ?? null,
    tableCode: orderMeta?.tableCode ?? null,
    rating: review.rating,
    tags: review.tags ?? [],
    comment: review.comment,
    effectiveSentiment: review.manualSentiment ?? review.aiSentiment,
    aiSentiment: review.aiSentiment,
    aiProbPositive: review.aiProbPositive,
    aiConfidence: review.aiConfidence,
    aiNeedsReview: review.aiNeedsReview,
    aiModelVersion: review.aiModelVersion,
    aiStatus: review.aiStatus,
    aiScoredAt: review.aiScoredAt ? review.aiScoredAt.toISOString() : null,
    aiError: review.aiError,
    manualSentiment: review.manualSentiment,
    manualLabeledBy: review.manualLabeledBy,
    manualLabeledAt: review.manualLabeledAt
      ? review.manualLabeledAt.toISOString()
      : null,
    createdAt: review.createdAt.toISOString(),
    updatedAt: review.updatedAt.toISOString(),
  };
}

export function toReviewExportRow(review: ReviewEntity): ReviewExportRowDto {
  if (!review.manualSentiment || !review.manualLabeledAt) {
    throw new Error('UNLABELED_REVIEW_EXPORT');
  }
  return {
    reviewId: review.id,
    rating: review.rating,
    comment: review.comment,
    manualSentiment: review.manualSentiment,
    aiSentiment: review.aiSentiment,
    aiProbPositive: review.aiProbPositive,
    aiModelVersion: review.aiModelVersion,
    manualLabeledAt: review.manualLabeledAt.toISOString(),
  };
}
