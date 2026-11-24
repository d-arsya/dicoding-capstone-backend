import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { AppEnv } from '../../config/env.schema.js';

const sentimentResponseSchema = z.object({
  label: z.enum(['positive', 'neutral', 'negative']),
  probPositive: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  needsReview: z.boolean(),
  modelVersion: z.string().min(1).max(64),
});

export type SentimentPrediction = z.infer<typeof sentimentResponseSchema>;

export interface PredictSentimentInput {
  text: string;
  tenantId: string;
  reviewId: string;
}

const REQUEST_TIMEOUT_MS = 3_000;

@Injectable()
export class SentimentClient {
  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  isEnabled(): boolean {
    return Boolean(this.getBaseUrl() && this.getServiceToken());
  }

  async predict(input: PredictSentimentInput): Promise<SentimentPrediction> {
    const baseUrl = this.getBaseUrl();
    const token = this.getServiceToken();
    if (!baseUrl || !token) throw new Error('SENTIMENT_SERVICE_DISABLED');

    const response = await fetch(
      `${baseUrl.replace(/\/+$/, '')}/v1/internal/sentiment/predict`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Service-Token': token,
        },
        body: JSON.stringify({
          text: input.text,
          tenantId: input.tenantId,
          reviewId: input.reviewId,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      if (response.status === 503)
        throw new Error('SENTIMENT_MODEL_UNAVAILABLE');
      if (response.status === 401) throw new Error('SENTIMENT_UNAUTHORIZED');
      throw new Error(`SENTIMENT_HTTP_${response.status}`);
    }

    const raw: unknown = await response.json();
    const parsed = sentimentResponseSchema.safeParse(raw);
    if (!parsed.success) throw new Error('SENTIMENT_INVALID_RESPONSE');
    return parsed.data;
  }

  private getBaseUrl(): string | undefined {
    return this.config.get('SENTIMENT_API_URL');
  }

  private getServiceToken(): string | undefined {
    return (
      this.config.get('SENTIMENT_SERVICE_TOKEN') ??
      this.config.get('CHATBOT_SERVICE_TOKEN')
    );
  }
}
