import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { AppEnv } from '../config/env.schema.js';
import {
  chatbotNotConfigured,
  chatbotUpstreamUnavailable,
} from './chatbot-errors.js';

const METRICS_TIMEOUT_MS = 5_000;
/** Batas tenant per permintaan di layanan chatbot (kontrak-chatbot.md 5.7). */
export const METRICS_MAX_TENANTS = 100;

const totalsSchema = z.object({
  conversations: z.number().int(),
  messages: z.number().int(),
  quickReplyMessages: z.number().int(),
  itemsAdded: z.number().int(),
  failedTurns: z.number().int(),
  abortedTurns: z.number().int(),
  firstTextP50Ms: z.number().int().nullable(),
  firstTextP95Ms: z.number().int().nullable(),
  turnP95Ms: z.number().int().nullable(),
  tokensIn: z.number().int(),
  tokensOut: z.number().int(),
  costUsd: z.number(),
});

const aggregateSchema = z.object({
  totals: totalsSchema,
  daily: z.array(
    z.object({
      date: z.string(),
      conversations: z.number().int(),
      messages: z.number().int(),
      itemsAdded: z.number().int(),
      costUsd: z.number(),
    }),
  ),
  hourly: z.array(z.number().int()).length(24),
});

const tenantMetricsSchema = aggregateSchema.extend({ tenantId: z.string() });

const metricsResponseSchema = z.object({
  tenants: z.array(tenantMetricsSchema),
  combined: aggregateSchema.nullable().default(null),
});

export type ChatbotAggregate = z.infer<typeof aggregateSchema>;
export type ChatbotTenantMetrics = z.infer<typeof tenantMetricsSchema>;
export type ChatbotMetricTotals = z.infer<typeof totalsSchema>;
export type ChatbotMetrics = z.infer<typeof metricsResponseSchema>;

/**
 * Agregat pemakaian chatbot dari layanan AI (tanpa isi percakapan). Dipanggil
 * server-to-server dengan `X-Service-Token`, sama seperti arah sebaliknya.
 */
@Injectable()
export class ChatbotMetricsClient {
  private readonly chatbotUrl: string | undefined;
  private readonly serviceToken: string | undefined;

  constructor(config: ConfigService<AppEnv, true>) {
    this.chatbotUrl = config.get('CHATBOT_URL');
    this.serviceToken = config.get('CHATBOT_SERVICE_TOKEN');
  }

  async fetch(input: {
    from: Date;
    to: Date;
    tenants: Array<{ id: string; timezone: string }>;
    /** Agregat gabungan; semua tenant harus memakai zona waktu yang sama. */
    combined?: boolean;
  }): Promise<ChatbotMetrics> {
    const { chatbotUrl, serviceToken } = this;
    if (!chatbotUrl || !serviceToken) throw chatbotNotConfigured();
    const tenants: ChatbotTenantMetrics[] = [];
    const parts: ChatbotAggregate[] = [];
    for (let i = 0; i < input.tenants.length; i += METRICS_MAX_TENANTS) {
      const result = await this.request(chatbotUrl, serviceToken, {
        from: input.from.toISOString(),
        to: input.to.toISOString(),
        tenants: input.tenants.slice(i, i + METRICS_MAX_TENANTS),
        combined: input.combined ?? false,
      });
      tenants.push(...result.tenants);
      if (result.combined) parts.push(result.combined);
    }
    return { tenants, combined: mergeAggregates(parts) };
  }

  private async request(
    chatbotUrl: string,
    serviceToken: string,
    body: unknown,
  ): Promise<ChatbotMetrics> {
    let response: globalThis.Response;
    try {
      response = await fetch(new URL('/v1/internal/metrics', chatbotUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Service-Token': serviceToken,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(METRICS_TIMEOUT_MS),
      });
    } catch {
      throw chatbotUpstreamUnavailable();
    }
    if (!response.ok) throw chatbotUpstreamUnavailable();
    const parsed = metricsResponseSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (!parsed.success) throw chatbotUpstreamUnavailable();
    return parsed.data;
  }
}

/**
 * Gabungan beberapa potongan (> 100 tenant). Hitungan bisa dijumlahkan karena
 * tenant tiap potongan berbeda; persentil tidak, jadi dikosongkan.
 */
function mergeAggregates(parts: ChatbotAggregate[]): ChatbotAggregate | null {
  if (parts.length <= 1) return parts[0] ?? null;
  const sum = (pick: (totals: ChatbotMetricTotals) => number) =>
    parts.reduce((total, part) => total + pick(part.totals), 0);
  const daily = new Map<string, ChatbotAggregate['daily'][number]>();
  for (const day of parts.flatMap((part) => part.daily)) {
    const current = daily.get(day.date);
    daily.set(
      day.date,
      current
        ? {
            date: day.date,
            conversations: current.conversations + day.conversations,
            messages: current.messages + day.messages,
            itemsAdded: current.itemsAdded + day.itemsAdded,
            costUsd: current.costUsd + day.costUsd,
          }
        : day,
    );
  }
  return {
    totals: {
      conversations: sum((t) => t.conversations),
      messages: sum((t) => t.messages),
      quickReplyMessages: sum((t) => t.quickReplyMessages),
      itemsAdded: sum((t) => t.itemsAdded),
      failedTurns: sum((t) => t.failedTurns),
      abortedTurns: sum((t) => t.abortedTurns),
      firstTextP50Ms: null,
      firstTextP95Ms: null,
      turnP95Ms: null,
      tokensIn: sum((t) => t.tokensIn),
      tokensOut: sum((t) => t.tokensOut),
      costUsd: sum((t) => t.costUsd),
    },
    daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
    hourly: Array.from({ length: 24 }, (_, hour) =>
      parts.reduce((total, part) => total + (part.hourly[hour] ?? 0), 0),
    ),
  };
}
