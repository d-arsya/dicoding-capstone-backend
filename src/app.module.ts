import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { envSchema, type AppEnv } from './config/env.schema.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { IntegrationModule } from './integrations/integration.module.js';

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
            ],
            censor: '[REDACTED]',
          },
          transport:
            config.get('NODE_ENV') === 'production'
              ? undefined
              : {
                  target: 'pino-pretty',
                  options: {
                    colorize: true,
                    singleLine: true,
                    translateTime: 'SYS:standard',
                  },
                },
        },
      }),
    }),
    DatabaseModule,
    IntegrationModule,
    HealthModule,
  ],
})
export class AppModule {}
