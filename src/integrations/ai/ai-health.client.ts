import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  disabledIntegration,
  type IntegrationHealthChecker,
  type IntegrationHealthResult,
} from '../../common/integration/integration-health.types.js';
import type { AppEnv } from '../../config/env.schema.js';

interface AiHealthResponse {
  status?: string;
  version?: string;
  backend_latency_ms?: number;
  deepseek_latency_ms?: number;
}

@Injectable()
export class AiHealthClient implements IntegrationHealthChecker {
  readonly integration = 'ai' as const;

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  async check(): Promise<IntegrationHealthResult> {
    const aiUrl =
      this.config.get('CHATBOT_URL') ?? this.config.get('SENTIMENT_API_URL');
    if (!aiUrl) {
      return disabledIntegration(this.integration);
    }

    const startedAt = Date.now();
    try {
      const response = await fetch(`${aiUrl.replace(/\/+$/, '')}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(3_000),
      });

      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        return {
          integration: this.integration,
          status: 'down',
          checkedAt: new Date().toISOString(),
          latencyMs,
          errorCode: `AI_HTTP_${response.status}`,
        };
      }

      const body = (await response.json()) as AiHealthResponse;
      const isUp = body.status === 'ok';

      return {
        integration: this.integration,
        status: isUp ? 'up' : 'down',
        checkedAt: new Date().toISOString(),
        latencyMs,
        providerStatus: body.status ?? 'UNKNOWN',
        ...(isUp ? {} : { errorCode: 'AI_STATUS_NOT_OK' }),
      };
    } catch {
      return {
        integration: this.integration,
        status: 'down',
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        errorCode: 'AI_UNAVAILABLE',
      };
    }
  }
}
