import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { UserEntity } from '../auth/entities/user.entity.js';
import { IntegrationModule } from '../integrations/integration.module.js';
import { ReportingModule } from '../reporting/reporting.module.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { PlatformAuditLogEntity } from './entities/platform-audit-log.entity.js';
import { TenantPayoutEntity } from './entities/tenant-payout.entity.js';
import { PlatformAuthService } from './platform-auth.service.js';
import { PlatformController } from './platform.controller.js';
import { PlatformGuard } from './platform.guard.js';
import { PlatformService } from './platform.service.js';

@Module({
  imports: [
    JwtModule.register({}),
    TypeOrmModule.forFeature([
      RestaurantConfigEntity,
      UserEntity,
      PlatformAuditLogEntity,
      TenantPayoutEntity,
    ]),
    AuthModule,
    TenancyModule,
    ReportingModule,
    ReviewsModule,
    IntegrationModule,
  ],
  controllers: [PlatformController],
  providers: [PlatformAuthService, PlatformGuard, PlatformService],
})
export class PlatformModule {}
