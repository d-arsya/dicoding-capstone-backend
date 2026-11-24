import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { z } from 'zod';
import { SentimentClient } from '../integrations/sentiment/sentiment.client.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import {
  ReviewAiStatus,
  ReviewEntity,
  ReviewSentimentLabel,
} from './entities/review.entity.js';
import type {
  PlatformSentimentOverviewResponseDto,
  PlatformSentimentReloadResponseDto,
  PlatformSentimentTenantDetailResponseDto,
  PlatformSentimentTenantRowDto,
  PlatformSentimentTotalsDto,
  PlatformSentimentVersionDto,
} from './platform-sentiment.dto.js';
import { sentimentServiceDisabled } from './review-errors.js';

export const platformSentimentQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export type PlatformSentimentQueryInput = z.infer<
  typeof platformSentimentQuerySchema
>;

function computeOverrideRate(
  overrideCount: number,
  manualLabeledCount: number,
): number | null {
  if (manualLabeledCount <= 0) return null;
  return Number(((overrideCount / manualLabeledCount) * 100).toFixed(1));
}

@Injectable()
export class PlatformSentimentService {
  constructor(
    @InjectRepository(ReviewEntity)
    private readonly reviews: Repository<ReviewEntity>,
    @InjectRepository(RestaurantConfigEntity)
    private readonly tenants: Repository<RestaurantConfigEntity>,
    private readonly sentimentClient: SentimentClient,
  ) {}

  async overview(
    input: PlatformSentimentQueryInput,
  ): Promise<PlatformSentimentOverviewResponseDto> {
    const cutoff = new Date(Date.now() - input.days * 24 * 60 * 60 * 1000);
    const [modelHealth, totals, byModelVersion, tenants] = await Promise.all([
      this.sentimentClient.checkHealth(),
      this.aggregateTotals(cutoff),
      this.aggregateByModelVersion(cutoff),
      this.aggregateByTenant(cutoff),
    ]);

    return {
      days: input.days,
      modelHealth,
      totals,
      byModelVersion,
      tenants,
    };
  }

  async tenantDetail(
    tenantId: string,
    input: PlatformSentimentQueryInput,
  ): Promise<PlatformSentimentTenantDetailResponseDto> {
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant tidak ditemukan.',
      });
    }

    const cutoff = new Date(Date.now() - input.days * 24 * 60 * 60 * 1000);
    const [totals, ratingDistribution, byModelVersion] = await Promise.all([
      this.aggregateTotals(cutoff, tenantId),
      this.aggregateRatingDistribution(cutoff, tenantId),
      this.aggregateByModelVersion(cutoff, tenantId),
    ]);

    return {
      days: input.days,
      tenantId: tenant.id,
      tenantName: tenant.name,
      slug: tenant.slug,
      totals,
      ratingDistribution,
      byModelVersion,
    };
  }

  async reloadModel(): Promise<PlatformSentimentReloadResponseDto> {
    if (!this.sentimentClient.isEnabled()) throw sentimentServiceDisabled();
    try {
      return await this.sentimentClient.reload();
    } catch (error) {
      throw new ServiceUnavailableException({
        code: 'SENTIMENT_RELOAD_FAILED',
        message:
          error instanceof Error
            ? `Gagal memuat ulang model sentimen (${error.message}).`
            : 'Gagal memuat ulang model sentimen.',
      });
    }
  }

  private async aggregateTotals(
    cutoff: Date,
    tenantId?: string,
  ): Promise<PlatformSentimentTotalsDto> {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const qb = this.reviews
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
        `COUNT(*) FILTER (WHERE review.ai_status = '${ReviewAiStatus.FAILED}')::int`,
        'failedCount',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE review.manual_sentiment IS NOT NULL)::int',
        'manualLabeledCount',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE review.manual_sentiment IS NOT NULL AND review.ai_sentiment IS NOT NULL AND review.manual_sentiment <> review.ai_sentiment)::int',
        'overrideCount',
      )
      .where('review.created_at >= :cutoff', { cutoff })
      .setParameter('sevenDaysAgo', sevenDaysAgo);

    if (tenantId) {
      qb.andWhere('review.tenant_id = :tenantId', { tenantId });
    }

    const row = await qb.getRawOne<Record<string, string | number | null>>();
    const manualLabeledCount = Number(row?.manualLabeledCount ?? 0);
    const overrideCount = Number(row?.overrideCount ?? 0);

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
      failedCount: Number(row?.failedCount ?? 0),
      manualLabeledCount,
      overrideCount,
      overrideRate: computeOverrideRate(overrideCount, manualLabeledCount),
    };
  }

  private async aggregateByModelVersion(
    cutoff: Date,
    tenantId?: string,
  ): Promise<PlatformSentimentVersionDto[]> {
    const qb = this.reviews
      .createQueryBuilder('review')
      .select('review.ai_model_version', 'modelVersion')
      .addSelect('COUNT(*)::int', 'totalScored')
      .addSelect(
        'COUNT(*) FILTER (WHERE review.manual_sentiment IS NOT NULL)::int',
        'manualLabeledCount',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE review.manual_sentiment IS NOT NULL AND review.ai_sentiment IS NOT NULL AND review.manual_sentiment <> review.ai_sentiment)::int',
        'overrideCount',
      )
      .where('review.created_at >= :cutoff', { cutoff })
      .andWhere('review.ai_model_version IS NOT NULL')
      .groupBy('review.ai_model_version')
      .orderBy('COUNT(*)', 'DESC');

    if (tenantId) {
      qb.andWhere('review.tenant_id = :tenantId', { tenantId });
    }

    const rows = await qb.getRawMany<{
      modelVersion: string;
      totalScored: string | number;
      manualLabeledCount: string | number;
      overrideCount: string | number;
    }>();

    return rows.map((row) => {
      const manualLabeledCount = Number(row.manualLabeledCount);
      const overrideCount = Number(row.overrideCount);
      return {
        modelVersion: row.modelVersion,
        totalScored: Number(row.totalScored),
        manualLabeledCount,
        overrideCount,
        overrideRate: computeOverrideRate(overrideCount, manualLabeledCount),
      };
    });
  }

  private async aggregateByTenant(
    cutoff: Date,
  ): Promise<PlatformSentimentTenantRowDto[]> {
    const rows = await this.tenants
      .createQueryBuilder('tenant')
      .leftJoin(
        ReviewEntity,
        'review',
        'review.tenant_id = tenant.id AND review.created_at >= :cutoff',
        { cutoff },
      )
      .select('tenant.id', 'tenantId')
      .addSelect('tenant.name', 'tenantName')
      .addSelect('tenant.slug', 'slug')
      .addSelect('COUNT(review.id)::int', 'totalReviews')
      .addSelect('ROUND(AVG(review.rating)::numeric, 2)', 'averageRating')
      .addSelect(
        `COUNT(review.id) FILTER (WHERE COALESCE(review.manual_sentiment, review.ai_sentiment) = '${ReviewSentimentLabel.POSITIVE}')::int`,
        'positiveCount',
      )
      .addSelect(
        `COUNT(review.id) FILTER (WHERE COALESCE(review.manual_sentiment, review.ai_sentiment) = '${ReviewSentimentLabel.NEUTRAL}')::int`,
        'neutralCount',
      )
      .addSelect(
        `COUNT(review.id) FILTER (WHERE COALESCE(review.manual_sentiment, review.ai_sentiment) = '${ReviewSentimentLabel.NEGATIVE}')::int`,
        'negativeCount',
      )
      .addSelect(
        'COUNT(review.id) FILTER (WHERE review.ai_needs_review = true AND review.manual_sentiment IS NULL)::int',
        'needsReviewCount',
      )
      .addSelect(
        `COUNT(review.id) FILTER (WHERE review.ai_status = '${ReviewAiStatus.FAILED}')::int`,
        'failedCount',
      )
      .addSelect(
        'COUNT(review.id) FILTER (WHERE review.manual_sentiment IS NOT NULL)::int',
        'manualLabeledCount',
      )
      .addSelect(
        'COUNT(review.id) FILTER (WHERE review.manual_sentiment IS NOT NULL AND review.ai_sentiment IS NOT NULL AND review.manual_sentiment <> review.ai_sentiment)::int',
        'overrideCount',
      )
      .groupBy('tenant.id')
      .addGroupBy('tenant.name')
      .addGroupBy('tenant.slug')
      .orderBy('COUNT(review.id)', 'DESC')
      .addOrderBy('tenant.name', 'ASC')
      .getRawMany<Record<string, string | number | null>>();

    return rows.map((row) => {
      const manualLabeledCount = Number(row.manualLabeledCount ?? 0);
      const overrideCount = Number(row.overrideCount ?? 0);
      return {
        tenantId: String(row.tenantId),
        tenantName: String(row.tenantName),
        slug: String(row.slug),
        totalReviews: Number(row.totalReviews ?? 0),
        averageRating:
          row.averageRating !== null && row.averageRating !== undefined
            ? Number(row.averageRating)
            : null,
        positiveCount: Number(row.positiveCount ?? 0),
        neutralCount: Number(row.neutralCount ?? 0),
        negativeCount: Number(row.negativeCount ?? 0),
        needsReviewCount: Number(row.needsReviewCount ?? 0),
        failedCount: Number(row.failedCount ?? 0),
        manualLabeledCount,
        overrideCount,
        overrideRate: computeOverrideRate(overrideCount, manualLabeledCount),
      };
    });
  }

  private async aggregateRatingDistribution(
    cutoff: Date,
    tenantId: string,
  ): Promise<Array<{ rating: number; count: number }>> {
    const rows = await this.reviews
      .createQueryBuilder('review')
      .select('review.rating', 'rating')
      .addSelect('COUNT(*)::int', 'count')
      .where('review.tenant_id = :tenantId', { tenantId })
      .andWhere('review.created_at >= :cutoff', { cutoff })
      .groupBy('review.rating')
      .getRawMany<{ rating: string | number; count: string | number }>();

    const byRating = new Map(
      rows.map((r) => [Number(r.rating), Number(r.count)]),
    );
    return [5, 4, 3, 2, 1].map((rating) => ({
      rating,
      count: byRating.get(rating) ?? 0,
    }));
  }
}
