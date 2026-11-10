import {
  ForbiddenException,
  Logger,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import type { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { Logger as PinoLogger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { CsrfService } from './auth/csrf.service.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { ApiResponseInterceptor } from './common/api-response.interceptor.js';
import { apiDocsDescription, scalarConfig } from './config/api-docs.config.js';
import { IntegrationHealthService } from './common/integration/integration-health.service.js';
import { requestLoggingMiddleware } from './observability/request-logging.middleware.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(PinoLogger));
  const logger = new Logger('Bootstrap');
  const config = app.get(ConfigService);
  const integrationHealth = app.get(IntegrationHealthService);
  const csrf = app.get(CsrfService);

  app.use(cookieParser());
  app.use(requestLoggingMiddleware);
  app.use((request: Request, _response: Response, next: NextFunction): void => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      next();
      return;
    }
    if (!csrf.validate(request)) {
      next(
        new ForbiddenException({
          code: 'CSRF_INVALID',
          message: 'Invalid CSRF token',
        }),
      );
      return;
    }
    next();
  });
  app.use((request: Request, response: Response, next: NextFunction): void => {
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      request.path === '/'
    ) {
      response.redirect(302, '/docs');
      return;
    }

    next();
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.useGlobalInterceptors(new ApiResponseInterceptor());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableCors({
    origin: config.getOrThrow<string[]>('CORS_ORIGINS'),
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
    allowedHeaders: [
      'Content-Type',
      'X-CSRF-Token',
      'X-Action-Pin',
      'X-Request-Id',
    ],
  });
  app.enableShutdownHooks();

  const openApiConfig = new DocumentBuilder()
    .setTitle('Banyu Bening | API Restoran')
    .setDescription(apiDocsDescription)
    .setVersion('1.0')
    .addCookieAuth('access_token')
    .build();
  const document = SwaggerModule.createDocument(app, openApiConfig);
  SwaggerModule.setup('openapi', app, document, {
    ui: false,
    raw: ['json'],
    jsonDocumentUrl: 'openapi.json',
  });
  app.use('/docs', apiReference(scalarConfig));

  if (config.get<string>('DUMP_EMAIL')) {
    logger.warn(
      { emailRedirectEnabled: true },
      'Email recipient redirect is enabled',
    );
  }

  void integrationHealth
    .checkAll()
    .then((results) => integrationHealth.logStartupResults(results))
    .catch(() => {
      logger.error('Integration startup diagnostics failed');
    });

  await app.listen(config.getOrThrow<number>('PORT'));
}
await bootstrap();
