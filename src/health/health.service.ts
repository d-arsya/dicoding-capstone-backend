import { Injectable } from '@nestjs/common';
import { IntegrationHealthService } from '../common/integration/integration-health.service.js';
import {
  type IntegrationHealthResult,
  type IntegrationName,
} from '../common/integration/integration-health.types.js';
import { HealthDataDto } from './health-response.dto.js';
import { appCommitSha, appVersion } from '../config/app-version.js';

@Injectable()
export class HealthService {
  constructor(private readonly integrationHealth: IntegrationHealthService) {}

  async getHealth(): Promise<HealthDataDto> {
    const integrationResults = await this.integrationHealth.checkAll();
    return {
      status: 'ok',
      version: appVersion,
      commitSha: appCommitSha,
      integrations: this.toIntegrationMap(integrationResults),
    };
  }

  private toIntegrationMap(results: IntegrationHealthResult[]) {
    const byName = new Map(
      results.map((result) => [result.integration, result]),
    );
    const getResult = (
      name: IntegrationName,
    ): Omit<IntegrationHealthResult, 'integration'> => {
      const result = byName.get(name);
      if (!result) throw new Error(`Missing integration result: ${name}`);
      const { integration: _integration, ...snapshot } = result;
      return snapshot;
    };

    return {
      database: getResult('database'),
      brevo: getResult('brevo'),
      centrifugo: getResult('centrifugo'),
      s3: getResult('s3'),
      waha: getResult('waha'),
      ai: getResult('ai'),
    } satisfies HealthDataDto['integrations'];
  }
}
