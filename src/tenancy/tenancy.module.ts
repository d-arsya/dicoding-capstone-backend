import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import { HostContextController } from './host-context.controller.js';
import { TenancyService } from './tenancy.service.js';
import { TrustedIngressMiddleware } from './trusted-ingress.middleware.js';

@Module({
  imports: [TypeOrmModule.forFeature([RestaurantConfigEntity])],
  controllers: [HostContextController],
  providers: [TenancyService, TrustedIngressMiddleware],
  exports: [TenancyService, TrustedIngressMiddleware],
})
export class TenancyModule {}
