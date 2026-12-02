import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CatalogModule } from '../catalog/catalog.module.js';
import { ComplaintsModule } from '../complaints/complaints.module.js';
import { RecommendationModule } from '../recommendation/recommendation.module.js';
import { RestaurantModule } from '../restaurant/restaurant.module.js';
import { ChatSessionService } from './chat-session.service.js';
import { ChatbotMetricsClient } from './chatbot-metrics.client.js';
import { ChatbotServiceGuard } from './chatbot-service.guard.js';
import {
  InternalChatbotController,
  PublicChatSessionController,
} from './chatbot.controller.js';
import { ChatbotService } from './chatbot.service.js';

@Module({
  imports: [
    JwtModule.register({}),
    RestaurantModule,
    CatalogModule,
    ComplaintsModule,
    RecommendationModule,
  ],
  controllers: [PublicChatSessionController, InternalChatbotController],
  providers: [
    ChatSessionService,
    ChatbotService,
    ChatbotServiceGuard,
    ChatbotMetricsClient,
  ],
  exports: [ChatSessionService, ChatbotMetricsClient],
})
export class ChatbotModule {}
