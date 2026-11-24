import { z } from 'zod';
import {
  ReviewAiStatus,
  ReviewSentimentLabel,
  ReviewTag,
} from './entities/review.entity.js';

export const reviewOrderTokenParamsSchema = z.object({
  orderToken: z.string().trim().min(16).max(128),
});

export const reviewIdParamsSchema = z.object({
  id: z.uuid(),
});

export const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  tags: z
    .array(z.nativeEnum(ReviewTag))
    .max(6)
    .transform((items) => Array.from(new Set(items)))
    .default([]),
  comment: z
    .string()
    .trim()
    .max(2000)
    .transform((value) => (value.length > 0 ? value : null))
    .optional(),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>;

const optionalBooleanQuery = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

export const listReviewsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sentiment: z.nativeEnum(ReviewSentimentLabel).optional(),
  needsReview: optionalBooleanQuery,
  aiStatus: z.nativeEnum(ReviewAiStatus).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

export type ListReviewsInput = z.infer<typeof listReviewsSchema>;

export const manualLabelReviewSchema = z.object({
  sentiment: z.nativeEnum(ReviewSentimentLabel).nullable(),
});

export type ManualLabelReviewInput = z.infer<typeof manualLabelReviewSchema>;
