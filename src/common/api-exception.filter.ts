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

export interface ValidationErrorItem {
  field: string;
  message: string;
}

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

    const code =
      typeof errorObject.code === 'string'
        ? errorObject.code
        : this.defaultErrorCode(status);

    let fields: Record<string, string> =
      errorObject.fields &&
      typeof errorObject.fields === 'object' &&
      !Array.isArray(errorObject.fields)
        ? (errorObject.fields as Record<string, string>)
        : {};
    const validationErrors: ValidationErrorItem[] = [];

    for (const [field, msg] of Object.entries(fields)) {
      if (typeof msg === 'string') {
        validationErrors.push({ field, message: msg });
      }
    }

    if (Array.isArray(errorObject.message)) {
      const parsedFields: Record<string, string> = { ...fields };
      for (const item of errorObject.message) {
        if (typeof item === 'string') {
          const colonIndex = item.indexOf(':');
          if (colonIndex > 0) {
            const fieldPath = item.slice(0, colonIndex).trim();
            const fieldMessage = item.slice(colonIndex + 1).trim();
            if (fieldPath && fieldMessage && !parsedFields[fieldPath]) {
              parsedFields[fieldPath] = fieldMessage;
              validationErrors.push({
                field: fieldPath,
                message: fieldMessage,
              });
            }
          } else {
            validationErrors.push({ field: '_root', message: item });
          }
        } else if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const path = Array.isArray(obj.path)
            ? obj.path.join('.')
            : typeof obj.path === 'string'
              ? obj.path
              : null;
          const msg =
            typeof obj.message === 'string'
              ? obj.message
              : JSON.stringify(item);
          if (path && !parsedFields[path]) {
            parsedFields[path] = msg;
            validationErrors.push({ field: path, message: msg });
          } else {
            validationErrors.push({ field: '_root', message: msg });
          }
        }
      }
      fields = parsedFields;
    }

    let parsedMessage: string;
    if (typeof errorObject.message === 'string') {
      parsedMessage = errorObject.message;
    } else if (
      Array.isArray(errorObject.message) &&
      errorObject.message.length > 0
    ) {
      parsedMessage = errorObject.message
        .map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
        .join('; ');
    } else if (typeof rawError === 'string') {
      parsedMessage = rawError;
    } else {
      parsedMessage =
        status >= 500 ? 'Terjadi kesalahan pada server' : 'Permintaan gagal';
    }

    const details =
      errorObject.details &&
      typeof errorObject.details === 'object' &&
      !Array.isArray(errorObject.details)
        ? (errorObject.details as Record<string, unknown>)
        : {};

    const error = {
      code,
      message: status >= 500 ? 'Terjadi kesalahan pada server' : parsedMessage,
      fields,
      details,
      requestId,
    };

    const body: ApiResponse<Record<string, never>> = {
      success: false,
      data: {},
      meta: null,
      error,
    };

    response.locals.errorCode = error.code;
    response.locals.errorMessage =
      status >= 500
        ? exception instanceof Error
          ? exception.message
          : 'Terjadi kesalahan pada server'
        : parsedMessage;
    response.locals.errorFields = fields;
    response.locals.validationErrors = validationErrors;
    response.locals.errorDetails = details;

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
