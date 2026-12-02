import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { AppEnv } from '../config/env.schema.js';

/** Batas waktu panggilan ke layanan AI; lewat dari ini Nest memakai cadangan. */
export const RECOMMENDATION_TIMEOUT_MS = 300;
/** Pemutus sirkuit: buka setelah galat berturut-turut, coba lagi setelah jeda. */
export const BREAKER_FAILURES = 5;
export const BREAKER_COOLDOWN_MS = 30_000;

const responseSchema = z.object({
  items: z.array(
    z.object({
      menuItemId: z.string(),
      source: z.enum([
        'kurasi',
        'pembelian_bersama',
        'kategori',
        'terlaris',
        'andalan',
      ]),
      anchor: z.string().nullable(),
      score: z.number(),
    }),
  ),
  version: z.string(),
});

export type AiRecommendation = z.infer<typeof responseSchema>;

export class RecommendationUnavailableError extends Error {}

/**
 * Klien modul rekomendasi di layanan AI (`/v1/internal/recommendation/recommend`).
 * Memakai alamat dan token layanan chatbot karena keduanya berjalan di layanan yang sama.
 */
@Injectable()
export class RecommendationClient {
  private readonly logger = new Logger(RecommendationClient.name);
  private readonly baseUrl: string | undefined;
  private readonly serviceToken: string | undefined;
  private failures = 0;
  private openUntil = 0;

  constructor(config: ConfigService<AppEnv, true>) {
    this.baseUrl = config.get('CHATBOT_URL');
    this.serviceToken = config.get('CHATBOT_SERVICE_TOKEN');
  }

  async recommend(body: unknown): Promise<AiRecommendation> {
    const { baseUrl, serviceToken } = this;
    if (!baseUrl || !serviceToken)
      throw new RecommendationUnavailableError('not_configured');
    if (Date.now() < this.openUntil)
      throw new RecommendationUnavailableError('circuit_open');
    try {
      const response = await fetch(
        new URL('/v1/internal/recommendation/recommend', baseUrl),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Service-Token': serviceToken,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(RECOMMENDATION_TIMEOUT_MS),
        },
      );
      if (!response.ok) throw new Error(`status_${response.status}`);
      const parsed = responseSchema.parse(await response.json());
      this.failures = 0;
      return parsed;
    } catch (error) {
      this.failures += 1;
      if (this.failures >= BREAKER_FAILURES) {
        this.openUntil = Date.now() + BREAKER_COOLDOWN_MS;
        this.failures = 0;
        this.logger.warn({ msg: 'recommendation_circuit_open' });
      }
      throw new RecommendationUnavailableError(
        error instanceof Error ? error.name : 'unknown',
      );
    }
  }
}
