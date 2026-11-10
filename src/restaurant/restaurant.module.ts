import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { RestaurantConfigEntity } from './entities/restaurant-config.entity.js';
import { TaxRateEntity } from './entities/tax-rate.entity.js';
import { RestaurantController } from './restaurant.controller.js';
import { RestaurantService } from './restaurant.service.js';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule.forFeature([RestaurantConfigEntity, TaxRateEntity]),
  ],
  controllers: [RestaurantController],
  providers: [RestaurantService],
  exports: [RestaurantService],
})
export class RestaurantModule {}
