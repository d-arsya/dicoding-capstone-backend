import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { IntegrationModule } from '../integrations/integration.module.js';
import { OrderEntity } from '../orders/entities/order.entity.js';
import { ReviewEntity } from './entities/review.entity.js';
import { ReviewSentimentWorker } from './review-sentiment.worker.js';
import {
  PublicReviewsController,
  ReviewsController,
} from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([ReviewEntity, OrderEntity]),
    AuthModule,
    IntegrationModule,
  ],
  controllers: [PublicReviewsController, ReviewsController],
  providers: [ReviewsService, ReviewSentimentWorker],
  exports: [ReviewsService],
})
export class ReviewsModule {}
