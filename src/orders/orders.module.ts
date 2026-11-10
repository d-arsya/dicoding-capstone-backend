import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { RestaurantModule } from '../restaurant/restaurant.module.js';
import { TablesModule } from '../tables/tables.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import { InvoiceCounterEntity } from './entities/invoice-counter.entity.js';
import { OrderEntity } from './entities/order.entity.js';
import { OrderItemEntity } from './entities/order-item.entity.js';
import { OrderItemOptionEntity } from './entities/order-item-option.entity.js';
import { OrderStatusHistoryEntity } from './entities/order-status-history.entity.js';
import {
  CashierOrderController,
  PublicOrderController,
  PublicOrderTrackingController,
} from './orders.controller.js';
import { OrderExpiryScheduler } from './order-expiry.scheduler.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [
    AuthModule,
    CatalogModule,
    RestaurantModule,
    TablesModule,
    InventoryModule,
    TypeOrmModule.forFeature([
      IdempotencyRecordEntity,
      InvoiceCounterEntity,
      OrderEntity,
      OrderItemEntity,
      OrderItemOptionEntity,
      OrderStatusHistoryEntity,
    ]),
  ],
  controllers: [
    PublicOrderController,
    PublicOrderTrackingController,
    CashierOrderController,
  ],
  providers: [OrdersService, OrderExpiryScheduler],
  exports: [OrdersService],
})
export class OrdersModule {}
