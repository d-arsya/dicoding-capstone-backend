import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { ChatbotModule } from '../chatbot/chatbot.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { RestaurantModule } from '../restaurant/restaurant.module.js';
import { TablesModule } from '../tables/tables.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { IntegrationModule } from '../integrations/integration.module.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import { InvoiceCounterEntity } from './entities/invoice-counter.entity.js';
import { OrderEntity } from './entities/order.entity.js';
import { OrderItemEntity } from './entities/order-item.entity.js';
import { OrderItemOptionEntity } from './entities/order-item-option.entity.js';
import { OrderStatusHistoryEntity } from './entities/order-status-history.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import { PaymentProofAttemptEntity } from './entities/payment-proof-attempt.entity.js';
import { PaymentStatusHistoryEntity } from './entities/payment-status-history.entity.js';
import { CashierShiftEntity } from './entities/cashier-shift.entity.js';
import { CashierShiftController } from './cashier-shift.controller.js';
import { CashierShiftService } from './cashier-shift.service.js';
import {
  CashierOrderController,
  PublicOrderController,
  PublicOrderTrackingController,
} from './orders.controller.js';
import { OrderExpiryScheduler } from './order-expiry.scheduler.js';
import { CashierOrderService } from './cashier-order.service.js';
import { OrdersService } from './orders.service.js';
import {
  CashierPaymentController,
  PublicPaymentController,
  StaffRealtimeController,
} from './payment.controller.js';
import { PaymentProofService } from './payment-proof.service.js';
import { PaymentService } from './payment.service.js';
import { PublicOrderService } from './public-order.service.js';

@Module({
  imports: [
    AuthModule,
    ChatbotModule,
    CatalogModule,
    RestaurantModule,
    TablesModule,
    InventoryModule,
    IntegrationModule,
    TypeOrmModule.forFeature([
      IdempotencyRecordEntity,
      InvoiceCounterEntity,
      OrderEntity,
      OrderItemEntity,
      OrderItemOptionEntity,
      OrderStatusHistoryEntity,
      PaymentEntity,
      PaymentProofAttemptEntity,
      PaymentStatusHistoryEntity,
      CashierShiftEntity,
    ]),
  ],
  controllers: [
    PublicOrderController,
    PublicOrderTrackingController,
    CashierOrderController,
    PublicPaymentController,
    CashierPaymentController,
    StaffRealtimeController,
    CashierShiftController,
  ],
  providers: [
    OrdersService,
    PublicOrderService,
    CashierOrderService,
    OrderExpiryScheduler,
    PaymentService,
    PaymentProofService,
    CashierShiftService,
  ],
  exports: [OrdersService, CashierShiftService, PaymentService],
})
export class OrdersModule {}
