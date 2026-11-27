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
import {
  midtransNotificationSchema,
  type MidtransNotificationPayload,
} from '../integrations/midtrans/midtrans.schemas.js';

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
  async handleMidtransWebhook(
    @Body({ schema: midtransNotificationSchema })
    payload: MidtransNotificationPayload,
  ) {
    return this.midtransService.handleWebhook(payload);
  }

  @Post(':type')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Menerima webhook publik pihak ketiga berdasarkan tipe',
  })
  handleUnknownWebhook(
    @Param('type') type: string,
    @Body() _payload: Record<string, unknown>,
  ) {
    this.logger.warn(`Unknown webhook type received: ${type}`);
    throw new NotFoundException({
      code: 'UNKNOWN_WEBHOOK_TYPE',
      message: `Tipe webhook ${type} tidak didukung`,
    });
  }
}
