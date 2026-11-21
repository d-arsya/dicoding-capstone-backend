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
    const errorCode =
      typeof response.locals.errorCode === 'string'
        ? response.locals.errorCode
        : null;
    const errorMessage =
      typeof response.locals.errorMessage === 'string'
        ? response.locals.errorMessage
        : null;
    const validationErrors =
      Array.isArray(response.locals.validationErrors) &&
      response.locals.validationErrors.length > 0
        ? response.locals.validationErrors
        : undefined;
    const errorFields =
      response.locals.errorFields &&
      typeof response.locals.errorFields === 'object' &&
      Object.keys(response.locals.errorFields).length > 0
        ? response.locals.errorFields
        : undefined;
    const errorDetails =
      response.locals.errorDetails &&
      typeof response.locals.errorDetails === 'object' &&
      Object.keys(response.locals.errorDetails).length > 0
        ? response.locals.errorDetails
        : undefined;

    const validatedTenantId =
      (request as { user?: { tenantId?: string } }).user?.tenantId ??
      (
        request as {
          surfaceContext?: { tenant?: { id?: string } | null };
        }
      ).surfaceContext?.tenant?.id ??
      null;

    const details = {
      requestId,
      ...(validatedTenantId ? { tenantId: validatedTenantId } : {}),
      ...safeRequestDetails(request),
      statusCode: response.statusCode,
      responseLength: Number(response.getHeader('content-length')) || null,
      errorCode,
      ...(errorMessage ? { errorMessage } : {}),
      ...(validationErrors ? { validationErrors } : {}),
      ...(errorFields ? { errorFields } : {}),
      ...(errorDetails ? { errorDetails } : {}),
      durationMs: Math.round(durationMs * 100) / 100,
      outcome,
    };

    if (outcome === 'aborted') {
      logger.warn(details, 'HTTP request aborted');
    } else if (response.statusCode >= 500) {
      const msg = errorMessage
        ? `HTTP request failed: ${errorMessage}`
        : 'HTTP request failed';
      logger.error(details, msg);
    } else if (response.statusCode >= 400) {
      const msg = errorMessage
        ? `HTTP client error: ${errorMessage}`
        : 'HTTP client error';
      logger.warn(details, msg);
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
