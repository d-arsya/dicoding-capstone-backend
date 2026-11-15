import { ConsoleLogger, Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseQueryLogger } from '../src/database/database-query.logger.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { safeRequestDetails } from '../src/observability/request-logging.middleware.js';

afterEach(() => {
  Logger.overrideLogger(new ConsoleLogger());
  vi.restoreAllMocks();
});

describe('structured logging', () => {
  it('does not log successful queries', () => {
    const debug = vi.fn();
    Logger.overrideLogger({
      debug,
      error: vi.fn(),
      log: vi.fn(),
      warn: vi.fn(),
    });

    new DatabaseQueryLogger().logQuery('SELECT * FROM users WHERE id = $1');

    expect(debug).not.toHaveBeenCalled();
  });

  it('logs failed queries with safe diagnostic metadata', () => {
    const error = vi.fn();
    Logger.overrideLogger({
      debug: vi.fn(),
      error,
      log: vi.fn(),
      warn: vi.fn(),
    });
    const databaseError = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'orders_invoice_key',
    });

    new DatabaseQueryLogger().logQueryError(
      databaseError,
      'INSERT INTO orders (customer_phone) VALUES ($1)',
      ['08123456789'],
    );

    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'INSERT',
        relation: 'orders',
        parameterCount: 1,
        queryFingerprint: expect.any(String),
        errorCode: '23505',
        constraint: 'orders_invoice_key',
      }),
      'Database query failed',
      'Database',
    );
    expect(JSON.stringify(error.mock.calls[0])).not.toContain('08123456789');
  });

  it('includes the original error in unhandled exception logs', () => {
    const error = vi.fn();
    Logger.overrideLogger({
      debug: vi.fn(),
      error,
      log: vi.fn(),
      warn: vi.fn(),
    });
    const exception = new Error('order insert failed');
    const response = {
      getHeader: vi.fn().mockReturnValue('request-123'),
      locals: {},
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const request = {
      method: 'POST',
      baseUrl: '/api/v1/public/tables',
      path: '/secret-token/orders',
      route: { path: ':tableToken/orders' },
      params: { tableToken: 'secret-token' },
      query: {},
      body: {
        customerPhone: '08123456789',
        paymentMethod: 'cash',
        items: [{ menuItemId: 'menu-secret', quantity: 2 }],
      },
      get: vi.fn().mockReturnValue(undefined),
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    };

    new ApiExceptionFilter().catch(exception, host as never);

    expect(error).toHaveBeenCalledWith(
      {
        requestId: 'request-123',
        request: safeRequestDetails(request as never),
        response: {
          statusCode: 500,
          errorCode: 'INTERNAL_SERVER_ERROR',
          errorMessage: 'Internal server error',
          fieldNames: [],
          detailNames: [],
        },
        err: exception,
      },
      'Unhandled exception',
      'ApiExceptionFilter',
    );
    expect(response.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(error.mock.calls[0])).not.toContain('secret-token');
    expect(JSON.stringify(error.mock.calls[0])).not.toContain('08123456789');
  });
});
