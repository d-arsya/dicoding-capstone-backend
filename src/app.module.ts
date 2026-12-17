import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { envSchema, type AppEnv } from './config/env.schema.js';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { IntegrationModule } from './integrations/integration.module.js';
import { StaffModule } from './staff/staff.module.js';
import { RestaurantModule } from './restaurant/restaurant.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { TablesModule } from './tables/tables.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { CsrfGuard } from './auth/csrf.guard.js';
import { TenancyModule } from './tenancy/tenancy.module.js';
import { TrustedIngressMiddleware } from './tenancy/trusted-ingress.middleware.js';
import { PlatformModule } from './platform/platform.module.js';
import { ChatbotModule } from './chatbot/chatbot.module.js';
import { ComplaintsModule } from './complaints/complaints.module.js';
import { RecommendationModule } from './recommendation/recommendation.module.js';
import { ReportingModule } from './reporting/reporting.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { MidtransModule } from './integrations/midtrans/midtrans.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
      validationSchema: envSchema,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => ({
        pinoHttp: {
          level: config.get('NODE_ENV') === 'production' ? 'info' : 'debug',
          autoLogging: false,
          quietReqLogger: true,
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers["x-action-pin"]',
              'req.headers["x-csrf-token"]',
              'req.headers["x-service-token"]',
              'req.query',
              'req.body',
              'res.headers["set-cookie"]',
              '*.password',
              '*.pin',
              '*.token',
              '*.accessToken',
              '*.refreshToken',
              '*.apiKey',
              '*.secret',
              '*.phone',
              '*.customerPhone',
              '*.qrisPayload',
            ],
            censor: '[REDACTED]',
          },
          ...(config.get('NODE_ENV') === 'production'
            ? {}
            : {
                transport: {
                  target: 'pino-pretty',
                  options: {
                    colorize: true,
                    singleLine: true,
                    translateTime: 'SYS:standard',
                  },
                },
              }),
        },
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => {
        const isProd = config.get('NODE_ENV', { infer: true }) === 'production';
        const skipThrottle =
          !isProd && config.get('THROTTLE_SKIP', { infer: true });
        const limit = config.get('THROTTLE_LIMIT', { infer: true });
        return {
          throttlers: [{ name: 'default', ttl: 60_000, limit }],
          skipIf: () => skipThrottle,
          getTracker: (request) => {
            const email =
              typeof request.body?.email === 'string'
                ? request.body.email.trim().toLowerCase()
                : 'anonymous';
            return `${request.ip ?? 'unknown'}:${email}`;
          },
        };
      },
    }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    TenancyModule,
    PlatformModule,
    IntegrationModule,
    AuthModule,
    StaffModule,
    RestaurantModule,
    CatalogModule,
    TablesModule,
    OrdersModule,
    InventoryModule,
    ChatbotModule,
    ComplaintsModule,
    RecommendationModule,
    ReportingModule,
    ReviewsModule,
    HealthModule,
    MidtransModule,
    WebhooksModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TrustedIngressMiddleware).forRoutes('*');
  }
}
