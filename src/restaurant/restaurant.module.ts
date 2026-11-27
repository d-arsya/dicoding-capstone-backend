import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { RestaurantConfigEntity } from './entities/restaurant-config.entity.js';
import { TaxRateEntity } from './entities/tax-rate.entity.js';
import { TenantPayoutEntity } from '../platform/entities/tenant-payout.entity.js';
import { PaymentEntity } from '../orders/entities/payment.entity.js';
import { IntegrationModule } from '../integrations/integration.module.js';
import { RestaurantController } from './restaurant.controller.js';
import { RestaurantService } from './restaurant.service.js';
import { QrisService } from './qris.service.js';

@Module({
  imports: [
    AuthModule,
    IntegrationModule,
    TypeOrmModule.forFeature([
      RestaurantConfigEntity,
      TaxRateEntity,
      TenantPayoutEntity,
      PaymentEntity,
    ]),
  ],
  controllers: [RestaurantController],
  providers: [RestaurantService, QrisService],
  exports: [RestaurantService],
})
export class RestaurantModule {}
