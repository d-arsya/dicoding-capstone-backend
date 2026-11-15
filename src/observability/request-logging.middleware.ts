import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestContext } from './request-context.js';

const logger = new Logger('HttpRequest');
const documentedPaths = new Set(['/', '/openapi.json', '/docs']);

export function safeRequestDetails(request: Request) {
  const route = request.route?.path;
  const path =
    typeof route === 'string'
      ? `${request.baseUrl}${route}`
      : documentedPaths.has(request.path)
        ? request.path
        : '[unmatched]';
  return {
    method: request.method,
    path,
    contentType: request.get('content-type')?.split(';')[0] ?? null,
    contentLength: Number(request.get('content-length')) || null,
    paramNames: Object.keys(request.params ?? {}).sort(),
    queryNames: Object.keys(request.query ?? {}).sort(),
    bodyShape: valueShape(request.body),
  };
}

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

    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const details = {
      requestId,
      ...safeRequestDetails(request),
      statusCode: response.statusCode,
      responseLength: Number(response.getHeader('content-length')) || null,
      errorCode:
        typeof response.locals.errorCode === 'string'
          ? response.locals.errorCode
          : null,
      durationMs: Math.round(durationMs * 100) / 100,
      outcome,
    };

    if (outcome === 'aborted') {
      logger.warn(details, 'HTTP request aborted');
    } else if (response.statusCode >= 500) {
      logger.error(details, 'HTTP request failed');
    } else if (response.statusCode >= 400) {
      logger.warn(details, 'HTTP client error');
    } else {
      logger.log(details, 'HTTP request');
    }
  };

  response.once('finish', () => logRequest('completed'));
  response.once('close', () => logRequest('aborted'));
  requestContext.run({ requestId }, next);
}

function valueShape(value: unknown, depth = 0): unknown {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return {
      type: 'array',
      length: value.length,
      ...(depth < 3 && value.length > 0
        ? { itemShape: valueShape(value[0], depth + 1) }
        : {}),
    };
  }
  if (typeof value !== 'object') return typeof value;
  if (depth >= 3) return 'object';
  return {
    type: 'object',
    fields: Object.entries(value)
      .slice(0, 20)
      .map(([name, nested]) => ({
        name,
        shape: valueShape(nested, depth + 1),
      })),
  };
}
