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

const sentimentHealthSchema = z.object({
  sentiment_ready: z.boolean().optional(),
  sentiment_model_version: z.string().nullable().optional(),
});

const sentimentReloadSchema = z.object({
  status: z.literal('reloaded'),
  modelVersion: z.string().min(1).max(64),
  source: z.string().min(1),
});

export type SentimentPrediction = z.infer<typeof sentimentResponseSchema>;
export type SentimentReloadResult = z.infer<typeof sentimentReloadSchema>;

export interface SentimentHealthStatus {
  configured: boolean;
  ready: boolean;
  modelVersion: string | null;
}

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

  async checkHealth(): Promise<SentimentHealthStatus> {
    const baseUrl = this.getBaseUrl();
    if (!baseUrl || !this.getServiceToken()) {
      return { configured: false, ready: false, modelVersion: null };
    }
    try {
      const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) {
        return { configured: true, ready: false, modelVersion: null };
      }
      const parsed = sentimentHealthSchema.safeParse(await response.json());
      if (!parsed.success) {
        return { configured: true, ready: false, modelVersion: null };
      }
      return {
        configured: true,
        ready: parsed.data.sentiment_ready ?? false,
        modelVersion: parsed.data.sentiment_model_version ?? null,
      };
    } catch {
      return { configured: true, ready: false, modelVersion: null };
    }
  }

  async reload(): Promise<SentimentReloadResult> {
    const baseUrl = this.getBaseUrl();
    const token = this.getServiceToken();
    if (!baseUrl || !token) throw new Error('SENTIMENT_SERVICE_DISABLED');

    const response = await fetch(
      `${baseUrl.replace(/\/+$/, '')}/v1/internal/sentiment/reload`,
      {
        method: 'POST',
        headers: { 'X-Service-Token': token },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) {
      if (response.status === 503)
        throw new Error('SENTIMENT_MODEL_UNAVAILABLE');
      if (response.status === 401) throw new Error('SENTIMENT_UNAUTHORIZED');
      throw new Error(`SENTIMENT_HTTP_${response.status}`);
    }
    const parsed = sentimentReloadSchema.safeParse(await response.json());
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
