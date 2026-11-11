import { Injectable } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import {
  disabledIntegration,
  type IntegrationHealthChecker,
  type IntegrationHealthResult,
} from '../../common/integration/integration-health.types.js';
import type { AppEnv } from '../../config/env.schema.js';

export interface CentrifugoEvent {
  channel: string;
  data: Record<string, unknown>;
}

@Injectable()
export class CentrifugoClient implements IntegrationHealthChecker {
  readonly integration = 'centrifugo' as const;

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  async check(): Promise<IntegrationHealthResult> {
    const url = this.config.get('CENTRIFUGO_URL');
    const apiKey = this.config.get('CENTRIFUGO_API_KEY');
    if (!url || !apiKey) return disabledIntegration(this.integration);

    const startedAt = Date.now();
    const response = await fetch(`${url.replace(/\/$/, '')}/api/info`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': apiKey,
      },
      body: '{}',
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) {
      throw new Error(`CENTRIFUGO_HTTP_${response.status}`);
    }

    const body = (await response.json()) as { error?: { code?: number } };
    if (body.error) {
      throw new Error(`CENTRIFUGO_API_${body.error.code ?? 'UNKNOWN'}`);
    }

    return {
      integration: this.integration,
      status: 'up',
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
    };
  }

  async publish(event: CentrifugoEvent): Promise<void> {
    const url = this.config.get('CENTRIFUGO_URL');
    const apiKey = this.config.get('CENTRIFUGO_API_KEY');
    if (!url || !apiKey) throw new Error('CENTRIFUGO_DISABLED');

    const response = await fetch(`${url.replace(/\/$/, '')}/api/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': apiKey,
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) throw new Error(`CENTRIFUGO_HTTP_${response.status}`);

    const body = (await response.json()) as { error?: { code?: number } };
    if (body.error) {
      throw new Error(`CENTRIFUGO_API_${body.error.code ?? 'UNKNOWN'}`);
    }
  }

  async createConnectionToken(
    subject: string,
    expiresInSeconds = 300,
  ): Promise<string> {
    const secret = this.config.get('CENTRIFUGO_TOKEN_SECRET');
    if (!secret) throw new Error('CENTRIFUGO_DISABLED');
    const payload = {
      sub: subject,
      aud: 'centrifugo',
      iss: 'banyu-bening-api',
    };
    return signHmacJwt(payload, secret, expiresInSeconds);
  }

  async createSubscriptionToken(
    subject: string,
    channel: string,
    expiresInSeconds = 300,
  ): Promise<string> {
    const secret = this.config.get('CENTRIFUGO_TOKEN_SECRET');
    if (!secret) throw new Error('CENTRIFUGO_DISABLED');
    const payload = {
      sub: subject,
      channel,
      aud: 'centrifugo',
      iss: 'banyu-bening-api',
    };
    return signHmacJwt(payload, secret, expiresInSeconds);
  }

  publicUrl(): string {
    const value = this.config.get('CENTRIFUGO_PUBLIC_URL');
    if (!value) throw new Error('CENTRIFUGO_DISABLED');
    return value;
  }
}

function signHmacJwt(
  payload: Record<string, unknown>,
  secret: string,
  expiresInSeconds: number,
): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
  };
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode(header)}.${encode(body)}`;
  const signature = createHmac('sha256', secret)
    .update(unsigned)
    .digest('base64url');
  return `${unsigned}.${signature}`;
}
