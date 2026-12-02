import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import {
  CashierRecommendationController,
  PublicRecommendationController,
  RecommendationSettingsController,
} from './recommendation.controller.js';
import { RecommendationClient } from './recommendation.client.js';
import { RecommendationEventsService } from './recommendation-events.service.js';
import { RecommendationReportService } from './recommendation-report.service.js';
import { RecommendationService } from './recommendation.service.js';
import { RecommendationSettingsService } from './recommendation-settings.service.js';
import { RecommendationSignalsService } from './recommendation-signals.service.js';

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [
    RecommendationSettingsController,
    PublicRecommendationController,
    CashierRecommendationController,
  ],
  providers: [
    RecommendationSettingsService,
    RecommendationSignalsService,
    RecommendationClient,
    RecommendationService,
    RecommendationEventsService,
    RecommendationReportService,
  ],
  exports: [RecommendationService, RecommendationReportService],
})
export class RecommendationModule {}
