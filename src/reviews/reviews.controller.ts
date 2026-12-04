import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Roles, SkipCsrf } from '../auth/auth.decorators.js';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import {
  PublicOrderReviewLookupResponseDto,
  PublicReviewResponseDto,
  ReviewExportRowDto,
  ReviewItemResponseDto,
  ReviewSummaryResponseDto,
} from './review-response.dto.js';
import {
  createReviewSchema,
  listReviewsSchema,
  manualLabelReviewSchema,
  reviewIdParamsSchema,
  reviewOrderTokenParamsSchema,
  type CreateReviewInput,
  type ListReviewsInput,
  type ManualLabelReviewInput,
} from './review.schemas.js';
import { ReviewsService } from './reviews.service.js';

@ApiTags('Public Reviews')
@Controller('public/orders')
export class PublicReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Post(':orderToken/review')
  @SkipCsrf()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(201)
  @ApiEnvelopeResponse(PublicReviewResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createPublicOrderReview',
    summary: 'Submit a customer review for a paid order',
  })
  create(
    @Param({ schema: reviewOrderTokenParamsSchema })
    params: {
      orderToken: string;
    },
    @Body({ schema: createReviewSchema }) input: CreateReviewInput,
  ) {
    return this.reviewsService.createPublicReview(params.orderToken, input);
  }

  @Get(':orderToken/review')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(PublicOrderReviewLookupResponseDto)
  @ApiOperation({
    operationId: 'getPublicOrderReview',
    summary: 'Get submitted customer review for an order',
  })
  get(
    @Param({ schema: reviewOrderTokenParamsSchema })
    params: {
      orderToken: string;
    },
  ) {
    return this.reviewsService.getPublicReview(params.orderToken);
  }
}

@ApiTags('Reviews')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get()
  @ApiPaginatedResponse(ReviewItemResponseDto)
  @ApiOperation({
    operationId: 'listReviews',
    summary: 'List tenant customer reviews with sentiment filters',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: listReviewsSchema }) input: ListReviewsInput,
  ) {
    return this.reviewsService.list(user.tenantId, input);
  }

  @Get('summary')
  @ApiEnvelopeResponse(ReviewSummaryResponseDto)
  @ApiOperation({
    operationId: 'getReviewsSummary',
    summary: 'Get tenant review and sentiment summary',
  })
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.reviewsService.summary(user.tenantId);
  }

  @Get('export')
  @ApiEnvelopeResponse(ReviewExportRowDto, { isArray: true })
  @ApiOperation({
    operationId: 'exportLabeledReviews',
    summary: 'Export manually labeled reviews for model retraining',
  })
  exportLabeled(@CurrentUser() user: AuthenticatedUser) {
    return this.reviewsService.exportLabeledDataset(user.tenantId);
  }

  @Patch(':id/sentiment')
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(ReviewItemResponseDto)
  @ApiOperation({
    operationId: 'setReviewManualSentiment',
    summary: 'Set or clear manual sentiment label for a review (Admin only)',
  })
  setManualSentiment(
    @CurrentUser() user: AuthenticatedUser,
    @Param({ schema: reviewIdParamsSchema }) params: { id: string },
    @Body({ schema: manualLabelReviewSchema }) input: ManualLabelReviewInput,
  ) {
    return this.reviewsService.setManualSentiment(
      user.tenantId,
      user.id,
      params.id,
      input,
    );
  }

  @Post(':id/retry-sentiment')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @ApiEnvelopeResponse(ReviewItemResponseDto)
  @ApiOperation({
    operationId: 'retryReviewSentiment',
    summary: 'Re-enqueue AI sentiment scoring for a review (Admin only)',
  })
  retrySentiment(
    @CurrentUser() user: AuthenticatedUser,
    @Param({ schema: reviewIdParamsSchema }) params: { id: string },
  ) {
    return this.reviewsService.retrySentiment(user.tenantId, params.id);
  }
}
