import { forwardRef, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../../database/database.module.js';
import { OrdersModule } from '../../orders/orders.module.js';
import { RestaurantModule } from '../../restaurant/restaurant.module.js';
import { MidtransClient } from './midtrans.client.js';
import { MidtransService } from './midtrans.service.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    RestaurantModule,
    forwardRef(() => OrdersModule),
  ],
  providers: [MidtransClient, MidtransService],
  exports: [MidtransClient, MidtransService],
})
export class MidtransModule {}
