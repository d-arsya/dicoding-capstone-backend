import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';
import { IntegrationModule } from '../integrations/integration.module.js';

@Module({
  controllers: [HealthController],
  providers: [HealthService],
  imports: [IntegrationModule],
})
export class HealthModule {}
