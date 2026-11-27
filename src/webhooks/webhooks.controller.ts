import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { SkipCsrf } from '../auth/auth.decorators.js';
import { MidtransService } from '../integrations/midtrans/midtrans.service.js';
import type { MidtransNotificationPayload } from '../integrations/midtrans/midtrans.types.js';

@ApiTags('Public - Webhooks')
@SkipCsrf()
@SkipThrottle()
@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);

  constructor(private readonly midtransService: MidtransService) {}

  @Post('midtrans')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Menerima notifikasi webhook Midtrans (Public/Unauthenticated)',
  })
  async handleMidtransWebhook(@Body() payload: MidtransNotificationPayload) {
    return this.midtransService.handleWebhook(payload);
  }

  @Post(':type')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Menerima webhook publik pihak ketiga berdasarkan tipe',
  })
  async handleWebhook(
    @Param('type') type: string,
    @Body() payload: Record<string, unknown>,
  ) {
    if (type === 'midtrans') {
      return this.midtransService.handleWebhook(
        payload as unknown as MidtransNotificationPayload,
      );
    }
    this.logger.warn(`Unknown webhook type received: ${type}`);
    throw new NotFoundException({
      code: 'UNKNOWN_WEBHOOK_TYPE',
      message: `Tipe webhook ${type} tidak didukung`,
    });
  }
}
