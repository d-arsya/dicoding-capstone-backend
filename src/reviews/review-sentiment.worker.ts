import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { IntegrationOutboxEntity } from '../integrations/integration-outbox.entity.js';
import {
  OutboxService,
  type OutboxHandler,
} from '../integrations/outbox.service.js';
import { SentimentClient } from '../integrations/sentiment/sentiment.client.js';
import {
  ReviewAiStatus,
  ReviewEntity,
  ReviewSentimentLabel,
} from './entities/review.entity.js';

export const SENTIMENT_OUTBOX_CHANNEL = 'ai:sentiment';
export const SENTIMENT_REQUESTED_EVENT = 'review.sentiment.requested';

@Injectable()
export class ReviewSentimentWorker implements OnModuleInit, OutboxHandler {
  private readonly logger = new Logger(ReviewSentimentWorker.name);

  constructor(
    private readonly outbox: OutboxService,
    private readonly sentimentClient: SentimentClient,
    @InjectRepository(ReviewEntity)
    private readonly reviews: Repository<ReviewEntity>,
  ) {}

  onModuleInit(): void {
    this.outbox.registerHandler(SENTIMENT_OUTBOX_CHANNEL, this);
  }

  async handle(row: IntegrationOutboxEntity): Promise<void> {
    const review = await this.reviews.findOne({
      where: { tenantId: row.tenantId, id: row.aggregateId },
    });
    if (!review) return;

    const text = review.comment?.trim();
    if (!text) {
      await this.reviews.update(
        { tenantId: row.tenantId, id: review.id },
        { aiStatus: ReviewAiStatus.SKIPPED, aiError: null },
      );
      return;
    }

    const prediction = await this.sentimentClient.predict({
      text,
      tenantId: review.tenantId,
      reviewId: review.id,
    });

    // Hanya memperbarui kolom `ai_*`; koreksi manual Admin tidak pernah ditimpa.
    await this.reviews.update(
      { tenantId: row.tenantId, id: review.id },
      {
        aiSentiment: prediction.label as ReviewSentimentLabel,
        aiProbPositive: prediction.probPositive,
        aiConfidence: prediction.confidence,
        aiNeedsReview: prediction.needsReview,
        aiModelVersion: prediction.modelVersion,
        aiStatus: ReviewAiStatus.COMPLETED,
        aiScoredAt: new Date(),
        aiError: null,
      },
    );

    this.logger.log(
      {
        tenantId: review.tenantId,
        reviewId: review.id,
        label: prediction.label,
        confidence: prediction.confidence,
        needsReview: prediction.needsReview,
        modelVersion: prediction.modelVersion,
      },
      'Review sentiment scored',
    );
  }

  async onDeadLetter(
    row: IntegrationOutboxEntity,
    errorCode: string,
  ): Promise<void> {
    await this.reviews.update(
      { tenantId: row.tenantId, id: row.aggregateId },
      {
        aiStatus: ReviewAiStatus.FAILED,
        aiError: errorCode.slice(0, 64),
      },
    );
  }
}
