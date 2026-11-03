import {
  CallHandler,
  ExecutionContext,
  Injectable,
  InternalServerErrorException,
  NestInterceptor,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { PaginatedResult } from './api-response.js';
import type { ApiData, ApiResponse } from './api-response.js';

@Injectable()
export class ApiResponseInterceptor implements NestInterceptor<
  unknown,
  ApiResponse
> {
  intercept(
    _context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Observable<ApiResponse> {
    return next.handle().pipe(
      map((value: unknown): ApiResponse => {
        if (value instanceof PaginatedResult) {
          return {
            success: true,
            data: value.data,
            meta: value.meta,
            error: null,
          };
        }

        if (
          value !== null &&
          value !== undefined &&
          typeof value !== 'string' &&
          typeof value !== 'object'
        ) {
          throw new InternalServerErrorException('Unsupported response data');
        }

        const data: ApiData = value ?? {};
        return { success: true, data, meta: null, error: null };
      }),
    );
  }
}
