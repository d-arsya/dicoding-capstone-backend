import { Injectable, Logger } from '@nestjs/common';
import {
  type IntegrationHealthChecker,
  type IntegrationHealthResult,
} from './integration-health.types.js';
import { withTimeout } from './integration-timeout.js';

const INTEGRATION_TIMEOUT_MS = 5_000;

@Injectable()
export class IntegrationHealthService {
  private readonly logger = new Logger(IntegrationHealthService.name);

  constructor(private readonly checkers: IntegrationHealthChecker[]) {}

  async checkAll(): Promise<IntegrationHealthResult[]> {
    return Promise.all(this.checkers.map((checker) => this.checkOne(checker)));
  }

  logStartupResults(results: IntegrationHealthResult[]): void {
    for (const result of results) {
      const context = {
        integration: result.integration,
        status: result.status,
        latencyMs: result.latencyMs,
        providerStatus: result.providerStatus,
        errorCode: result.errorCode,
        startupCheck: true,
      };

      if (result.status === 'down') {
        this.logger.warn(context, 'Integration startup check failed');
      } else {
        this.logger.log(context, 'Integration startup check completed');
      }
    }
  }

  private async checkOne(
    checker: IntegrationHealthChecker,
  ): Promise<IntegrationHealthResult> {
    try {
      return await withTimeout(checker.check(), INTEGRATION_TIMEOUT_MS);
    } catch (error: unknown) {
      return {
        integration: checker.integration,
        status: 'down',
        checkedAt: new Date().toISOString(),
        errorCode: this.getSafeErrorCode(error),
      };
    }
  }

  private getSafeErrorCode(error: unknown): string {
    if (error instanceof Error) {
      if (
        error.message === 'INTEGRATION_TIMEOUT' ||
        error.name === 'TimeoutError'
      ) {
        return 'INTEGRATION_TIMEOUT';
      }

      if (
        /^(DATABASE|BREVO|CENTRIFUGO|WAHA|S3)_[A-Z0-9_]+$/.test(error.message)
      ) {
        return error.message;
      }
    }

    const candidate = error as {
      code?: unknown;
      cause?: { code?: unknown };
    };
    const code =
      typeof candidate?.code === 'string'
        ? candidate.code
        : typeof candidate?.cause?.code === 'string'
          ? candidate.cause.code
          : undefined;

    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'DNS_NOT_FOUND';
    if (code === 'ETIMEDOUT') return 'CONNECTION_TIMEOUT';
    if (code === 'ECONNREFUSED') return 'CONNECTION_REFUSED';
    if (code === 'EAUTH') return 'AUTHENTICATION_FAILED';
    return 'INTEGRATION_UNAVAILABLE';
  }
}
