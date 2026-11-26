export type IntegrationStatus = 'up' | 'down' | 'disabled';

export type IntegrationName =
  'database' | 'brevo' | 'centrifugo' | 's3' | 'waha' | 'ai';

export interface IntegrationHealthResult {
  integration: IntegrationName;
  status: IntegrationStatus;
  checkedAt: string;
  latencyMs?: number;
  errorCode?: string;
  providerStatus?: string;
}

export interface IntegrationHealthChecker {
  readonly integration: IntegrationName;
  check(): Promise<IntegrationHealthResult>;
}

export function disabledIntegration(
  integration: IntegrationName,
): IntegrationHealthResult {
  return {
    integration,
    status: 'disabled',
    checkedAt: new Date().toISOString(),
  };
}
