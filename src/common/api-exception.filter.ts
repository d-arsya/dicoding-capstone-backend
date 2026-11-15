import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiResponse } from './api-response.js';
import { requestContext } from '../observability/request-context.js';
import { safeRequestDetails } from '../observability/request-logging.middleware.js';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const requestId =
      requestContext.getStore()?.requestId ??
      response.getHeader('X-Request-Id')?.toString() ??
      null;
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const rawError =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const errorObject =
      rawError && typeof rawError === 'object' && !Array.isArray(rawError)
        ? (rawError as Record<string, unknown>)
        : ({} as Record<string, unknown>);
    const error = {
      code:
        typeof errorObject.code === 'string'
          ? errorObject.code
          : this.defaultErrorCode(status),
      message:
        typeof errorObject.message === 'string'
          ? errorObject.message
          : status >= 500
            ? 'Internal server error'
            : 'Request failed',
      fields:
        errorObject.fields && typeof errorObject.fields === 'object'
          ? errorObject.fields
          : {},
      details:
        errorObject.details && typeof errorObject.details === 'object'
          ? errorObject.details
          : {},
      requestId,
    };
    const body: ApiResponse<Record<string, never>> = {
      success: false,
      data: {},
      meta: null,
      error,
    };

    response.locals.errorCode = error.code;
    if (!(exception instanceof HttpException)) {
      this.logger.error(
        {
          requestId,
          request: safeRequestDetails(request),
          response: {
            statusCode: status,
            errorCode: error.code,
            errorMessage: error.message,
            fieldNames: Object.keys(error.fields),
            detailNames: Object.keys(error.details),
          },
          err: exception,
        },
        'Unhandled exception',
      );
    }

    response.status(status).json(body);
  }

  private defaultErrorCode(status: number): string {
    if (status === HttpStatus.BAD_REQUEST) return 'BAD_REQUEST';
    if (status === HttpStatus.UNAUTHORIZED) return 'UNAUTHORIZED';
    if (status === HttpStatus.FORBIDDEN) return 'FORBIDDEN';
    if (status === HttpStatus.NOT_FOUND) return 'NOT_FOUND';
    if (status === HttpStatus.CONFLICT) return 'CONFLICT';
    if (status === HttpStatus.TOO_MANY_REQUESTS) return 'RATE_LIMITED';
    return status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_FAILED';
  }
}
