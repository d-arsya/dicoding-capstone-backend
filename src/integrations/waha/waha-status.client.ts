import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  disabledIntegration,
  type IntegrationHealthChecker,
  type IntegrationHealthResult,
} from '../../common/integration/integration-health.types.js';
import type { AppEnv } from '../../config/env.schema.js';

interface WahaSessionResponse {
  status?: string;
}

@Injectable()
export class WahaStatusClient implements IntegrationHealthChecker {
  readonly integration = 'waha' as const;

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  async check(): Promise<IntegrationHealthResult> {
    const endpoint = this.config.get('WAHA_ENDPOINT');
    const apiKey = this.config.get('WAHA_API_KEY');
    const sessionId = this.config.get('WAHA_SESSION_ID');
    if (!endpoint || !apiKey || !sessionId) {
      return disabledIntegration(this.integration);
    }

    const startedAt = Date.now();
    const response = await fetch(
      `${endpoint.replace(/\/$/, '')}/api/sessions/${encodeURIComponent(sessionId)}`,
      {
        headers: { 'X-Api-Key': apiKey },
        signal: AbortSignal.timeout(5_000),
      },
    );

    if (!response.ok) throw new Error(`WAHA_HTTP_${response.status}`);

    const body = (await response.json()) as WahaSessionResponse;
    const providerStatus = body.status ?? 'UNKNOWN';
    const isWorking = providerStatus === 'WORKING';

    return {
      integration: this.integration,
      status: isWorking ? 'up' : 'down',
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      providerStatus,
      ...(isWorking ? {} : { errorCode: `WAHA_SESSION_${providerStatus}` }),
    };
  }
}
