import { Module } from '@nestjs/common';
import { MidtransModule } from '../integrations/midtrans/midtrans.module.js';
import { WebhooksController } from './webhooks.controller.js';

@Module({
  imports: [MidtransModule],
  controllers: [WebhooksController],
})
export class WebhooksModule {}
