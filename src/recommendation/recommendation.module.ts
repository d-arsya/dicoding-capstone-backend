import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { RecommendationSettingsController } from './recommendation.controller.js';
import { RecommendationSettingsService } from './recommendation-settings.service.js';
import { RecommendationSignalsService } from './recommendation-signals.service.js';

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [RecommendationSettingsController],
  providers: [RecommendationSettingsService, RecommendationSignalsService],
  exports: [RecommendationSettingsService, RecommendationSignalsService],
})
export class RecommendationModule {}
