import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/tenant-owned.entity.js';

export enum ReviewSentimentLabel {
  POSITIVE = 'positive',
  NEUTRAL = 'neutral',
  NEGATIVE = 'negative',
}

export enum ReviewAiStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  SKIPPED = 'skipped',
  FAILED = 'failed',
}

export enum ReviewTag {
  SLOW_SERVICE = 'slow_service',
  TASTY = 'tasty',
  FRIENDLY_STAFF = 'friendly_staff',
  COLD_FOOD = 'cold_food',
  GOOD_VALUE = 'good_value',
  COZY_PLACE = 'cozy_place',
}

const nullableNumberTransformer = {
  to: (value: number | null) => value,
  from: (value: string | number | null): number | null => {
    if (value === null || value === undefined) return null;
    const parsed = Number(value);
    return Number.isNaN(parsed) ? null : parsed;
  },
};

@Entity({ name: 'reviews' })
export class ReviewEntity extends TenantOwnedEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @Column({ type: 'smallint' })
  rating!: number;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  tags!: ReviewTag[];

  @Column({ type: 'text', nullable: true })
  comment!: string | null;

  @Column({
    name: 'ai_sentiment',
    type: 'enum',
    enum: ReviewSentimentLabel,
    enumName: 'review_sentiment_label',
    nullable: true,
  })
  aiSentiment!: ReviewSentimentLabel | null;

  @Column({
    name: 'ai_prob_positive',
    type: 'numeric',
    precision: 4,
    scale: 3,
    nullable: true,
    transformer: nullableNumberTransformer,
  })
  aiProbPositive!: number | null;

  @Column({
    name: 'ai_confidence',
    type: 'numeric',
    precision: 4,
    scale: 3,
    nullable: true,
    transformer: nullableNumberTransformer,
  })
  aiConfidence!: number | null;

  @Column({ name: 'ai_needs_review', type: 'boolean', default: false })
  aiNeedsReview!: boolean;

  @Column({
    name: 'ai_model_version',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  aiModelVersion!: string | null;

  @Column({
    name: 'ai_status',
    type: 'enum',
    enum: ReviewAiStatus,
    enumName: 'review_ai_status',
    default: ReviewAiStatus.SKIPPED,
  })
  aiStatus!: ReviewAiStatus;

  @Column({ name: 'ai_scored_at', type: 'timestamptz', nullable: true })
  aiScoredAt!: Date | null;

  @Column({ name: 'ai_error', type: 'varchar', length: 64, nullable: true })
  aiError!: string | null;

  @Column({
    name: 'manual_sentiment',
    type: 'enum',
    enum: ReviewSentimentLabel,
    enumName: 'review_sentiment_label',
    nullable: true,
  })
  manualSentiment!: ReviewSentimentLabel | null;

  @Column({ name: 'manual_labeled_by', type: 'uuid', nullable: true })
  manualLabeledBy!: string | null;

  @Column({ name: 'manual_labeled_at', type: 'timestamptz', nullable: true })
  manualLabeledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
