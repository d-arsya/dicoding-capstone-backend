import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import {
  DataSource,
  In,
  IsNull,
  Not,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { PaginatedResult } from '../common/api-response.js';
import { OutboxService } from '../integrations/outbox.service.js';
import { SentimentClient } from '../integrations/sentiment/sentiment.client.js';
import {
  OrderEntity,
  OrderPaymentStatus,
} from '../orders/entities/order.entity.js';
import {
  ReviewAiStatus,
  ReviewEntity,
  ReviewSentimentLabel,
} from './entities/review.entity.js';
import {
  reviewAlreadyExists,
  reviewCommentEmpty,
  reviewNotFound,
  reviewOrderNotFound,
  reviewOrderNotPaid,
  sentimentServiceDisabled,
} from './review-errors.js';
import {
  toPublicReviewDto,
  toReviewExportRow,
  toReviewItemDto,
} from './review-mappers.js';
import type {
  PublicOrderReviewLookupResponseDto,
  PublicReviewResponseDto,
  ReviewExportRowDto,
  ReviewItemResponseDto,
  ReviewSummaryResponseDto,
} from './review-response.dto.js';
import {
  SENTIMENT_OUTBOX_CHANNEL,
  SENTIMENT_REQUESTED_EVENT,
} from './review-sentiment.worker.js';
import type {
  CreateReviewInput,
  ListReviewsInput,
  ManualLabelReviewInput,
} from './review.schemas.js';

@Injectable()
export class ReviewsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly sentimentClient: SentimentClient,
    @InjectRepository(ReviewEntity)
    private readonly reviews: Repository<ReviewEntity>,
    @InjectRepository(OrderEntity)
    private readonly orders: Repository<OrderEntity>,
  ) {}

  async createPublicReview(
    orderToken: string,
    input: CreateReviewInput,
  ): Promise<PublicReviewResponseDto> {
    const order = await this.orders.findOne({
      where: { publicToken: orderToken },
    });
    if (!order) throw reviewOrderNotFound();
    if (order.paymentStatus !== OrderPaymentStatus.PAID) {
      throw reviewOrderNotPaid();
    }

    const comment = input.comment ?? null;
    const shouldScore = Boolean(comment) && this.sentimentClient.isEnabled();

    try {
      const saved = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(ReviewEntity);
        const existing = await repo.findOne({
          where: { tenantId: order.tenantId, orderId: order.id },
        });
        if (existing) throw reviewAlreadyExists();

        const review = repo.create({
          id: randomUUID(),
          tenantId: order.tenantId,
          orderId: order.id,
          rating: input.rating,
          tags: input.tags ?? [],
          comment,
          aiSentiment: null,
          aiProbPositive: null,
          aiConfidence: null,
          aiNeedsReview: false,
          aiModelVersion: null,
          aiStatus: shouldScore
            ? ReviewAiStatus.PENDING
            : ReviewAiStatus.SKIPPED,
          aiScoredAt: null,
          aiError: null,
          manualSentiment: null,
          manualLabeledBy: null,
          manualLabeledAt: null,
        });
        const persisted = await repo.save(review);

        if (shouldScore) {
          await this.outbox.enqueueEvent(manager, {
            tenantId: order.tenantId,
            destinationChannel: SENTIMENT_OUTBOX_CHANNEL,
            eventType: SENTIMENT_REQUESTED_EVENT,
            aggregateType: 'review',
            aggregateId: persisted.id,
            payload: { reviewId: persisted.id },
          });
        }
        return persisted;
      });
      return toPublicReviewDto(saved);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string } | undefined)?.code === '23505'
      ) {
        throw reviewAlreadyExists();
      }
      throw error;
    }
  }

  async getPublicReview(
    orderToken: string,
  ): Promise<PublicOrderReviewLookupResponseDto> {
    const order = await this.orders.findOne({
      where: { publicToken: orderToken },
    });
    if (!order) throw reviewOrderNotFound();

    const review = await this.reviews.findOne({
      where: { tenantId: order.tenantId, orderId: order.id },
    });
    return { review: review ? toPublicReviewDto(review) : null };
  }

  async list(
    tenantId: string,
    input: ListReviewsInput,
  ): Promise<PaginatedResult<ReviewItemResponseDto[]>> {
    const qb = this.reviews
      .createQueryBuilder('review')
      .where('review.tenant_id = :tenantId', { tenantId });

    if (input.sentiment) {
      qb.andWhere(
        'COALESCE(review.manual_sentiment, review.ai_sentiment) = :sentiment',
        { sentiment: input.sentiment },
      );
    }
    if (input.needsReview !== undefined) {
      qb.andWhere('review.ai_needs_review = :needsReview', {
        needsReview: input.needsReview,
      });
    }
    if (input.aiStatus) {
      qb.andWhere('review.ai_status = :aiStatus', { aiStatus: input.aiStatus });
    }
    if (input.rating !== undefined) {
      qb.andWhere('review.rating = :rating', { rating: input.rating });
    }

    qb.orderBy('review.created_at', 'DESC')
      .addOrderBy('review.id', 'DESC')
      .skip((input.page - 1) * input.pageSize)
      .take(input.pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const orderMetaMap = await this.loadOrderMeta(
      tenantId,
      rows.map((item) => item.orderId),
    );
    return new PaginatedResult(
      rows.map((item) => toReviewItemDto(item, orderMetaMap.get(item.orderId))),
      {
        page: input.page,
        limit: input.pageSize,
        total,
      },
    );
  }

  async summary(tenantId: string): Promise<ReviewSummaryResponseDto> {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const row = await this.reviews
      .createQueryBuilder('review')
      .select('COUNT(*)::int', 'totalReviews')
      .addSelect(
        'COUNT(*) FILTER (WHERE review.created_at >= :sevenDaysAgo)::int',
        'thisWeekReviews',
      )
      .addSelect('ROUND(AVG(review.rating)::numeric, 2)', 'averageRating')
      .addSelect(
        `COUNT(*) FILTER (WHERE COALESCE(review.manual_sentiment, review.ai_sentiment) = '${ReviewSentimentLabel.POSITIVE}')::int`,
        'positiveCount',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE COALESCE(review.manual_sentiment, review.ai_sentiment) = '${ReviewSentimentLabel.NEUTRAL}')::int`,
        'neutralCount',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE COALESCE(review.manual_sentiment, review.ai_sentiment) = '${ReviewSentimentLabel.NEGATIVE}')::int`,
        'negativeCount',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE COALESCE(review.manual_sentiment, review.ai_sentiment) IS NULL)::int',
        'unscoredCount',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE review.ai_needs_review = true AND review.manual_sentiment IS NULL)::int',
        'needsReviewCount',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE review.manual_sentiment IS NOT NULL)::int',
        'manualLabeledCount',
      )
      .where('review.tenant_id = :tenantId', { tenantId })
      .setParameter('sevenDaysAgo', sevenDaysAgo)
      .getRawOne<{
        totalReviews: string | number;
        thisWeekReviews: string | number;
        averageRating: string | null;
        positiveCount: string | number;
        neutralCount: string | number;
        negativeCount: string | number;
        unscoredCount: string | number;
        needsReviewCount: string | number;
        manualLabeledCount: string | number;
      }>();

    return {
      totalReviews: Number(row?.totalReviews ?? 0),
      thisWeekReviews: Number(row?.thisWeekReviews ?? 0),
      averageRating:
        row?.averageRating !== null && row?.averageRating !== undefined
          ? Number(row.averageRating)
          : null,
      positiveCount: Number(row?.positiveCount ?? 0),
      neutralCount: Number(row?.neutralCount ?? 0),
      negativeCount: Number(row?.negativeCount ?? 0),
      unscoredCount: Number(row?.unscoredCount ?? 0),
      needsReviewCount: Number(row?.needsReviewCount ?? 0),
      manualLabeledCount: Number(row?.manualLabeledCount ?? 0),
    };
  }

  async setManualSentiment(
    tenantId: string,
    actorId: string,
    reviewId: string,
    input: ManualLabelReviewInput,
  ): Promise<ReviewItemResponseDto> {
    const review = await this.reviews.findOne({
      where: { tenantId, id: reviewId },
    });
    if (!review) throw reviewNotFound();

    review.manualSentiment = input.sentiment;
    review.manualLabeledBy = input.sentiment ? actorId : null;
    review.manualLabeledAt = input.sentiment ? new Date() : null;
    const saved = await this.reviews.save(review);
    const meta = await this.loadOrderMeta(tenantId, [saved.orderId]);
    return toReviewItemDto(saved, meta.get(saved.orderId));
  }

  async retrySentiment(
    tenantId: string,
    reviewId: string,
  ): Promise<ReviewItemResponseDto> {
    if (!this.sentimentClient.isEnabled()) throw sentimentServiceDisabled();

    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(ReviewEntity);
      const review = await repo.findOne({
        where: { tenantId, id: reviewId },
      });
      if (!review) throw reviewNotFound();
      if (!review.comment?.trim()) throw reviewCommentEmpty();

      review.aiStatus = ReviewAiStatus.PENDING;
      review.aiError = null;
      const updated = await repo.save(review);

      await this.outbox.enqueueEvent(manager, {
        tenantId,
        destinationChannel: SENTIMENT_OUTBOX_CHANNEL,
        eventType: SENTIMENT_REQUESTED_EVENT,
        aggregateType: 'review',
        aggregateId: updated.id,
        payload: { reviewId: updated.id },
      });
      return updated;
    });
    const meta = await this.loadOrderMeta(tenantId, [saved.orderId]);
    return toReviewItemDto(saved, meta.get(saved.orderId));
  }

  async exportLabeledDataset(tenantId: string): Promise<ReviewExportRowDto[]> {
    const rows = await this.reviews.find({
      where: { tenantId, manualSentiment: Not(IsNull()) },
      order: { manualLabeledAt: 'DESC', id: 'DESC' },
    });
    return rows.map(toReviewExportRow);
  }

  private async loadOrderMeta(
    tenantId: string,
    orderIds: string[],
  ): Promise<
    Map<string, { invoiceNumber: string | null; tableCode: string | null }>
  > {
    const result = new Map<
      string,
      { invoiceNumber: string | null; tableCode: string | null }
    >();
    const uniqueIds = Array.from(new Set(orderIds));
    if (!uniqueIds.length) return result;
    const found = await this.orders.find({
      where: { tenantId, id: In(uniqueIds) },
      select: { id: true, invoiceNumber: true, tableCodeSnapshot: true },
    });
    for (const order of found) {
      result.set(order.id, {
        invoiceNumber: order.invoiceNumber,
        tableCode: order.tableCodeSnapshot,
      });
    }
    return result;
  }
}
