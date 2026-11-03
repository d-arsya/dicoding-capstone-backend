import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestContext } from './request-context.js';

const logger = new Logger('HttpRequest');
const documentedPaths = new Set(['/', '/openapi.json', '/docs']);

export function requestLoggingMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const requestId = randomUUID();
  const startedAt = process.hrtime.bigint();
  let logged = false;

  response.setHeader('X-Request-Id', requestId);

  const logRequest = (outcome: 'completed' | 'aborted'): void => {
    if (logged) return;
    logged = true;

    const route = request.route?.path;
    const path =
      typeof route === 'string'
        ? `${request.baseUrl}${route}`
        : documentedPaths.has(request.path)
          ? request.path
          : '[unmatched]';
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const details = {
      requestId,
      method: request.method,
      path,
      statusCode: response.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      outcome,
    };

    if (outcome === 'aborted') {
      logger.warn('HTTP request aborted', details);
    } else if (response.statusCode >= 500) {
      logger.error('HTTP request failed', details);
    } else if (response.statusCode >= 400) {
      logger.warn('HTTP client error', details);
    } else {
      logger.log('HTTP request', details);
    }
  };

  response.once('finish', () => logRequest('completed'));
  response.once('close', () => logRequest('aborted'));
  requestContext.run({ requestId }, next);
}
