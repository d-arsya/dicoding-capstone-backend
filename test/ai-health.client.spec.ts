import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiHealthClient } from '../src/integrations/ai/ai-health.client.js';
import type { AppEnv } from '../src/config/env.schema.js';

describe('AiHealthClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns disabled when no AI url is configured', async () => {
    const config = {
      get: vi.fn().mockReturnValue(undefined),
    } as unknown as ConfigService<AppEnv, true>;

    const client = new AiHealthClient(config);
    const result = await client.check();

    expect(result.integration).toBe('ai');
    expect(result.status).toBe('disabled');
  });

  it('returns up when AI health returns status ok', async () => {
    const config = {
      get: vi.fn((key: string) => {
        if (key === 'CHATBOT_URL') return 'http://localhost:8000';
        return undefined;
      }),
    } as unknown as ConfigService<AppEnv, true>;

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'ok',
          version: '0.2.0',
          backend_latency_ms: 5,
          deepseek_latency_ms: 120,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = new AiHealthClient(config);
    const result = await client.check();

    expect(result.integration).toBe('ai');
    expect(result.status).toBe('up');
    expect(result.providerStatus).toBe('ok');
    expect(result.latencyMs).toBeTypeOf('number');
  });

  it('returns down when AI returns non-200 HTTP status', async () => {
    const config = {
      get: vi.fn((key: string) => {
        if (key === 'CHATBOT_URL') return 'http://localhost:8000';
        return undefined;
      }),
    } as unknown as ConfigService<AppEnv, true>;

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'internal error' }), {
        status: 500,
      }),
    );

    const client = new AiHealthClient(config);
    const result = await client.check();

    expect(result.integration).toBe('ai');
    expect(result.status).toBe('down');
    expect(result.errorCode).toBe('AI_HTTP_500');
  });

  it('returns down when AI request fails with network error', async () => {
    const config = {
      get: vi.fn((key: string) => {
        if (key === 'SENTIMENT_API_URL') return 'http://localhost:8000';
        return undefined;
      }),
    } as unknown as ConfigService<AppEnv, true>;

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
      new Error('Connection refused'),
    );

    const client = new AiHealthClient(config);
    const result = await client.check();

    expect(result.integration).toBe('ai');
    expect(result.status).toBe('down');
    expect(result.errorCode).toBe('AI_UNAVAILABLE');
  });
});
