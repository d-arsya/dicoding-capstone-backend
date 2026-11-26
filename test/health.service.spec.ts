import { describe, expect, it } from 'vitest';
import { HealthService } from '../src/health/health.service.js';
import { IntegrationHealthService } from '../src/common/integration/integration-health.service.js';
import type { IntegrationHealthResult } from '../src/common/integration/integration-health.types.js';

describe('HealthService', () => {
  it('maps all integrations including ai', async () => {
    const mockResults: IntegrationHealthResult[] = [
      {
        integration: 'database',
        status: 'up',
        checkedAt: '2026-11-26T00:00:00.000Z',
      },
      {
        integration: 'brevo',
        status: 'disabled',
        checkedAt: '2026-11-26T00:00:00.000Z',
      },
      {
        integration: 'centrifugo',
        status: 'up',
        checkedAt: '2026-11-26T00:00:00.000Z',
      },
      {
        integration: 's3',
        status: 'up',
        checkedAt: '2026-11-26T00:00:00.000Z',
      },
      {
        integration: 'waha',
        status: 'disabled',
        checkedAt: '2026-11-26T00:00:00.000Z',
      },
      {
        integration: 'ai',
        status: 'up',
        checkedAt: '2026-11-26T00:00:00.000Z',
        latencyMs: 25,
      },
    ];

    const mockIntegrationHealth = {
      checkAll: async () => mockResults,
    } as unknown as IntegrationHealthService;

    const healthService = new HealthService(mockIntegrationHealth);
    const health = await healthService.getHealth();

    expect(health.status).toBe('ok');
    expect(health.integrations.ai).toBeDefined();
    expect(health.integrations.ai.status).toBe('up');
    expect(health.integrations.ai.latencyMs).toBe(25);
    expect(health.integrations.database.status).toBe('up');
  });
});
