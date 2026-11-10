import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  IntegrationHealthChecker,
  IntegrationHealthResult,
} from '../../common/integration/integration-health.types.js';

@Injectable()
export class DatabaseHealthClient implements IntegrationHealthChecker {
  readonly integration = 'database' as const;

  constructor(private readonly dataSource: DataSource) {}

  async check(): Promise<IntegrationHealthResult> {
    const startedAt = Date.now();
    await this.dataSource.query('SELECT 1');

    return {
      integration: this.integration,
      status: 'up',
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
    };
  }
}
