import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { OrdersService } from './orders.service.js';

@Injectable()
export class OrderExpiryScheduler {
  private readonly logger = new Logger(OrderExpiryScheduler.name);

  constructor(private readonly ordersService: OrdersService) {}

  @Interval(60_000)
  async expireDueOrders(): Promise<void> {
    try {
      await this.ordersService.expireDueOrdersOutsideTransaction(
        undefined,
        null,
      );
    } catch (error) {
      this.logger.error(
        { errorCode: error instanceof Error ? error.name : 'UNKNOWN' },
        'Order expiry sweep failed',
      );
    }
  }
}
