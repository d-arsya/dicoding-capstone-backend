import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ChatbotModule } from '../chatbot/chatbot.module.js';
import { RecommendationModule } from '../recommendation/recommendation.module.js';
import { AssistantReportingService } from './assistant-reporting.service.js';
import { ReportingController } from './reporting.controller.js';
import { ReportingService } from './reporting.service.js';

@Module({
  imports: [AuthModule, ChatbotModule, RecommendationModule],
  controllers: [ReportingController],
  providers: [ReportingService, AssistantReportingService],
  exports: [AssistantReportingService],
})
export class ReportingModule {}
