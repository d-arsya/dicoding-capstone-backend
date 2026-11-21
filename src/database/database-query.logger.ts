import { createHash } from 'node:crypto';
import { Logger as NestLogger } from '@nestjs/common';
import type { Logger as TypeOrmLogger } from 'typeorm';
import { requestContext } from '../observability/request-context.js';

const logger = new NestLogger('Database');

function queryDetails(query: string, parameters?: unknown[]) {
  const relation = queryRelation(query);
  return {
    operation: /^\s*([a-z]+)/i.exec(query)?.[1]?.toUpperCase() ?? 'UNKNOWN',
    ...(relation ? { relation } : {}),
    parameterCount: parameters?.length ?? 0,
    queryFingerprint: createHash('sha256')
      .update(query)
      .digest('hex')
      .slice(0, 16),
    requestId: requestContext.getStore()?.requestId ?? 'background',
  };
}

export class DatabaseQueryLogger implements TypeOrmLogger {
  logQuery(_query: string): void {}

  logQueryError(
    error: string | Error,
    query: string,
    parameters?: unknown[],
  ): void {
    const errorCode =
      error instanceof Error &&
      'code' in error &&
      typeof error.code === 'string'
        ? error.code
        : undefined;
    const constraint =
      error instanceof Error &&
      'constraint' in error &&
      typeof error.constraint === 'string'
        ? error.constraint
        : undefined;
    logger.error(
      {
        ...queryDetails(query, parameters),
        errorType: error instanceof Error ? error.name : 'DatabaseError',
        errorMessage: error instanceof Error ? error.message : error,
        ...(errorCode ? { errorCode } : {}),
        ...(constraint ? { constraint } : {}),
      },
      'Database query failed',
    );
  }

  logQuerySlow(
    durationMs: number,
    query: string,
    parameters?: unknown[],
  ): void {
    logger.warn(
      {
        ...queryDetails(query, parameters),
        durationMs,
      },
      'Slow database query',
    );
  }

  logSchemaBuild(message: string): void {
    logger.log({ message }, 'Database schema event');
  }

  logMigration(message: string): void {
    logger.log({ message }, 'Database migration event');
  }

  log(level: 'log' | 'info' | 'warn', message: unknown): void {
    const details = { message: String(message) };
    if (level === 'warn') {
      logger.warn(details, 'Database warning');
    } else {
      logger.log(details, 'Database event');
    }
  }
}

function queryRelation(query: string): string | null {
  const match = /\b(?:FROM|INTO|UPDATE|JOIN)\s+([a-z0-9_."]+)/i.exec(query);
  return match?.[1]?.replaceAll('"', '') ?? null;
}
