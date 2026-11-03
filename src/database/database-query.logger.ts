import { createHash } from 'node:crypto';
import { Logger as NestLogger } from '@nestjs/common';
import type { Logger as TypeOrmLogger } from 'typeorm';
import { requestContext } from '../observability/request-context.js';

const logger = new NestLogger('Database');

function queryDetails(query: string): Record<string, string> {
  return {
    operation: /^\s*([a-z]+)/i.exec(query)?.[1]?.toUpperCase() ?? 'UNKNOWN',
    queryFingerprint: createHash('sha256')
      .update(query)
      .digest('hex')
      .slice(0, 16),
    requestId: requestContext.getStore()?.requestId ?? 'background',
  };
}

export class DatabaseQueryLogger implements TypeOrmLogger {
  logQuery(query: string): void {
    logger.log('Database query', queryDetails(query));
  }

  logQueryError(error: string | Error, query: string): void {
    const code =
      error instanceof Error &&
      'code' in error &&
      typeof error.code === 'string'
        ? error.code
        : undefined;
    logger.error('Database query failed', {
      ...queryDetails(query),
      errorType: error instanceof Error ? error.name : 'DatabaseError',
      ...(code ? { errorCode: code } : {}),
    });
  }

  logQuerySlow(durationMs: number, query: string): void {
    logger.warn('Slow database query', {
      ...queryDetails(query),
      durationMs,
    });
  }

  logSchemaBuild(message: string): void {
    logger.log('Database schema event', { message });
  }

  logMigration(message: string): void {
    logger.log('Database migration event', { message });
  }

  log(level: 'log' | 'info' | 'warn', message: unknown): void {
    const details = { message: String(message) };
    if (level === 'warn') {
      logger.warn('Database warning', details);
    } else {
      logger.log('Database event', details);
    }
  }
}
