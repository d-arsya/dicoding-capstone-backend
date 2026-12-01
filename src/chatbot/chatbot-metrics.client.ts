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

/** Label intent v1 (kontrak-chatbot.md 5.8) plus pesan yang belum berlabel. */
export const INTENT_KEYS = [
  'pemesanan',
  'tanya_menu',
  'info_resto',
  'keluhan',
  'sapaan_penutup',
  'di_luar_topik',
  'belum_berlabel',
] as const;
export type IntentKey = (typeof INTENT_KEYS)[number];

const intentCountsSchema = z.object({
  pemesanan: z.number().int(),
  tanya_menu: z.number().int(),
  info_resto: z.number().int(),
  keluhan: z.number().int(),
  sapaan_penutup: z.number().int(),
  di_luar_topik: z.number().int(),
  belum_berlabel: z.number().int(),
});

/** Kesehatan model intent: hanya untuk Platform Admin, tidak diteruskan ke tenant. */
const intentHealthSchema = z.object({
  bySource: z.object({
    aturan: z.number().int(),
    model: z.number().int(),
    llm: z.number().int(),
  }),
  modelConfidence: z.array(z.number().int()).length(10),
  llmChecked: z.number().int(),
  modelLlmDisagreed: z.number().int(),
  tokensIn: z.number().int(),
  tokensOut: z.number().int(),
  costUsd: z.number(),
});

/** Bagian yang ditambahkan layanan AI setelah rilis pertama label intent. */
const countsRecordSchema = z.record(z.string(), z.number().int());
const optional = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((value) => value ?? null);

const intentsSchema = z.object({
  version: z.string(),
  // Dilepas layanan AI (INTENT_BETA) setelah validasi Fase V; versi lama tidak mengirimnya.
  beta: z.boolean().default(true),
  byIntent: intentCountsSchema,
  byDay: z.array(z.object({ date: z.string(), counts: intentCountsSchema })),
  health: intentHealthSchema,
  // Label utama atau label kedua (mis. keluhan + pemesanan).
  byIntentAny: optional(countsRecordSchema),
  infoTopics: optional(countsRecordSchema),
  unanswered: optional(
    z.object({ total: z.number().int(), byKey: countsRecordSchema }),
  ),
  menuQuestionSessions: optional(
    z.object({
      count: z.number().int(),
      truncated: z.boolean(),
      sessionIds: z.array(z.string()).nullable(),
    }),
  ),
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
  // Layanan AI sebelum label intent (migrasi 0003) tidak mengirim bagian ini.
  intents: intentsSchema.nullish().transform((value) => value ?? null),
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
export type ChatbotIntents = z.infer<typeof intentsSchema>;
export type IntentCounts = z.infer<typeof intentCountsSchema>;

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
    /** Id sesi yang bertanya menu, untuk dicocokkan dengan pesanan. */
    includeSessions?: boolean;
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
        includeSessions: input.includeSessions ?? false,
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
    intents: mergeIntents(parts.map((part) => part.intents)),
  };
}

export function emptyIntentCounts(): IntentCounts {
  return Object.fromEntries(INTENT_KEYS.map((key) => [key, 0])) as IntentCounts;
}

function addCounts(a: IntentCounts, b: IntentCounts): IntentCounts {
  return Object.fromEntries(
    INTENT_KEYS.map((key) => [key, a[key] + b[key]]),
  ) as IntentCounts;
}

/** Null bila ada potongan tanpa label intent: jumlah sebagian akan menyesatkan. */
function mergeIntents(
  parts: Array<ChatbotIntents | null>,
): ChatbotIntents | null {
  if (parts.some((part) => part === null)) return null;
  const intents = parts as ChatbotIntents[];
  const byDay = new Map<string, IntentCounts>();
  for (const day of intents.flatMap((part) => part.byDay))
    byDay.set(
      day.date,
      addCounts(byDay.get(day.date) ?? emptyIntentCounts(), day.counts),
    );
  const sumRecords = (
    pick: (part: ChatbotIntents) => Record<string, number> | null,
  ) => {
    const records = intents.map(pick);
    if (records.some((record) => record === null)) return null;
    const total: Record<string, number> = {};
    for (const record of records as Array<Record<string, number>>)
      for (const [key, value] of Object.entries(record))
        total[key] = (total[key] ?? 0) + value;
    return total;
  };
  const unanswered = intents.map((part) => part.unanswered);
  const menu = intents.map((part) => part.menuQuestionSessions);
  const health = intents.map((part) => part.health);
  const sum = (pick: (h: ChatbotIntents['health']) => number) =>
    health.reduce((total, item) => total + pick(item), 0);
  return {
    version: intents[0]?.version ?? 'v1',
    beta: intents.some((part) => part.beta),
    byIntent: intents.reduce(
      (total, part) => addCounts(total, part.byIntent),
      emptyIntentCounts(),
    ),
    byDay: [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, counts]) => ({ date, counts })),
    health: {
      bySource: {
        aturan: sum((h) => h.bySource.aturan),
        model: sum((h) => h.bySource.model),
        llm: sum((h) => h.bySource.llm),
      },
      modelConfidence: Array.from({ length: 10 }, (_, bucket) =>
        sum((h) => h.modelConfidence[bucket] ?? 0),
      ),
      llmChecked: sum((h) => h.llmChecked),
      modelLlmDisagreed: sum((h) => h.modelLlmDisagreed),
      tokensIn: sum((h) => h.tokensIn),
      tokensOut: sum((h) => h.tokensOut),
      costUsd: sum((h) => h.costUsd),
    },
    byIntentAny: sumRecords((part) => part.byIntentAny),
    infoTopics: sumRecords((part) => part.infoTopics),
    unanswered: unanswered.some((part) => part === null)
      ? null
      : {
          total: unanswered.reduce(
            (total, part) => total + (part?.total ?? 0),
            0,
          ),
          byKey: sumRecords((part) => part.unanswered?.byKey ?? null) ?? {},
        },
    // Potongan > 100 tenant: hanya jumlah; id sesi tidak digabung.
    menuQuestionSessions: menu.some((part) => part === null)
      ? null
      : {
          count: menu.reduce((total, part) => total + (part?.count ?? 0), 0),
          truncated: menu.some((part) => part?.truncated),
          sessionIds: null,
        },
  };
}
