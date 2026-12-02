import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ChatbotMetricsClient,
  emptyIntentCounts,
  type ChatbotAggregate,
  type ChatbotIntents,
  type ChatbotMetricTotals,
} from '../chatbot/chatbot-metrics.client.js';
import { ChatComplaintCategory } from '../complaints/entities/chat-complaint.entity.js';
import { OrderStatus } from '../orders/entities/order.entity.js';
import { RecommendationReportService } from '../recommendation/recommendation-report.service.js';
import {
  RestaurantConfigEntity,
  TenantStatus,
} from '../restaurant/entities/restaurant-config.entity.js';
import {
  ASSISTANT_REPORT_MAX_DAYS,
  type ReportingAssistantInput,
} from './reporting.schemas.js';
import { addDays, formatLocalDate } from './reporting.service.js';

/** Pesanan yang tidak jadi tidak dihitung sebagai hasil percakapan. */
const EXCLUDED_ORDER_STATUSES = [OrderStatus.EXPIRED, OrderStatus.VOIDED];

type Range = { from: string; to: string };

/**
 * Dasbor Asisten AI (PRD Fase 2, kontrak-chatbot.md 5.7). Angka percakapan dari
 * layanan AI, atribusi pesanan dari `orders.chat_session_id`. Tanpa isi percakapan.
 */
@Injectable()
export class AssistantReportingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly metrics: ChatbotMetricsClient,
    private readonly recommendations: RecommendationReportService,
  ) {}

  /**
   * `intentHealth` hanya untuk Platform Admin: Owner dan Admin tenant menerima
   * distribusi label saja, tanpa metrik kesehatan model (kontrak-chatbot.md 5.8).
   */
  async owner(
    tenantId: string,
    input: ReportingAssistantInput,
    { intentHealth = false }: { intentHealth?: boolean } = {},
  ) {
    const tenant = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: tenantId });
    if (!tenant)
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant tidak ditemukan',
      });
    const range = resolveRange(
      input,
      formatLocalDate(new Date(), tenant.timezone),
    );
    const [{ start, end }] = (await this.dataSource.query(
      `SELECT CAST($1 AS timestamp) AT TIME ZONE CAST($3 AS text) AS "start",
              (CAST($2 AS date) + INTERVAL '1 day') AT TIME ZONE CAST($3 AS text) AS "end"`,
      [range.from, range.to, tenant.timezone],
    )) as [{ start: Date; end: Date }];

    const {
      tenants: [metrics],
    } = await this.metrics.fetch({
      from: start,
      to: end,
      tenants: [{ id: tenantId, timezone: tenant.timezone }],
      includeSessions: true,
    });
    const orderDays = (await this.dataSource.query(
      `SELECT to_char(("created_at" AT TIME ZONE $4)::date, 'YYYY-MM-DD') AS "date",
              count(DISTINCT "chat_session_id")::int AS "sessions"
       FROM "orders"
       WHERE "tenant_id" = $1 AND "chat_session_id" IS NOT NULL
         AND "status" <> ALL($5::order_status[])
         AND "created_at" >= $2 AND "created_at" < $3
       GROUP BY 1`,
      [tenantId, start, end, tenant.timezone, EXCLUDED_ORDER_STATUSES],
    )) as Array<{ date: string; sessions: number }>;
    const [{ sessions }] = (await this.dataSource.query(
      `SELECT count(DISTINCT "chat_session_id")::int AS "sessions"
       FROM "orders"
       WHERE "tenant_id" = $1 AND "chat_session_id" IS NOT NULL
         AND "status" <> ALL($4::order_status[])
         AND "created_at" >= $2 AND "created_at" < $3`,
      [tenantId, start, end, EXCLUDED_ORDER_STATUSES],
    )) as [{ sessions: number }];

    return {
      period: { ...range, timezone: tenant.timezone },
      retentionDays: ASSISTANT_REPORT_MAX_DAYS,
      chatbotEnabled: tenant.chatbotEnabled,
      totals: withOrders(metrics?.totals ?? emptyTotals(), sessions),
      daily: fillDays(range, metrics, orderDays),
      hourly: metrics?.hourly ?? emptyHours(),
      intents: intentReport(
        range,
        metrics?.intents ?? null,
        intentHealth,
        await this.menuSessionsWithOrder(
          tenantId,
          metrics?.intents?.menuQuestionSessions?.sessionIds ?? [],
          start,
          end,
        ),
      ),
      recommendations: await this.recommendations.report(
        [tenantId],
        start,
        end,
      ),
    };
  }

  /** Sesi yang bertanya menu lalu berakhir dengan pesanan (orders.chat_session_id). */
  private async menuSessionsWithOrder(
    tenantId: string,
    sessionIds: string[],
    start: Date,
    end: Date,
  ): Promise<number> {
    if (!sessionIds.length) return 0;
    const [{ sessions }] = (await this.dataSource.query(
      `SELECT count(DISTINCT "chat_session_id")::int AS "sessions"
       FROM "orders"
       WHERE "tenant_id" = $1 AND "chat_session_id" = ANY($2::uuid[])
         AND "status" <> ALL($5::order_status[])
         AND "created_at" >= $3 AND "created_at" < $4`,
      [tenantId, sessionIds, start, end, EXCLUDED_ORDER_STATUSES],
    )) as [{ sessions: number }];
    return sessions;
  }

  /**
   * Rincian satu tenant untuk Platform Admin: angka agregat yang sama dengan
   * laporan Owner (zona waktu tenant), tanpa isi percakapan atau pesanan.
   */
  async platformTenant(tenantId: string, input: ReportingAssistantInput) {
    const tenant = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: tenantId });
    if (!tenant)
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant tidak ditemukan',
      });
    return {
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      ...(await this.owner(tenantId, input, { intentHealth: true })),
    };
  }

  /** Semua tenant aktif; hari dihitung dalam UTC karena tenant bisa beda zona waktu. */
  async platform(input: ReportingAssistantInput) {
    const today = formatLocalDate(new Date(), 'UTC');
    const range = resolveRange(input, today);
    const tenants = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .find({
        where: { status: TenantStatus.ACTIVE },
        order: { name: 'ASC' },
      });
    const current = await this.platformWindow(range, tenants);
    const complaints = await this.platformComplaints(range, tenants);
    const coPurchase = new Map(
      (
        await this.recommendations.coPurchaseStatus(
          tenants.map((tenant) => tenant.id),
        )
      ).map(({ tenantId, ...status }) => [tenantId, status]),
    );

    // Pembanding hanya bila datanya masih tersimpan (rentang <= 15 hari).
    const length = dates(range).length;
    const previousRange = {
      from: addDays(range.from, -length),
      to: addDays(range.from, -1),
    };
    const oldest = addDays(today, 1 - ASSISTANT_REPORT_MAX_DAYS);
    const previous =
      previousRange.from >= oldest
        ? (await this.platformWindow(previousRange, tenants)).totals
        : null;

    return {
      period: { ...range, timezone: 'UTC' },
      retentionDays: ASSISTANT_REPORT_MAX_DAYS,
      totals: {
        tenants: current.rows.length,
        tenantsWithChatbot: current.rows.filter((row) => row.chatbotEnabled)
          .length,
        ...current.totals,
      },
      previous: previous && {
        ...previousRange,
        conversations: previous.conversations,
        messages: previous.messages,
        itemsAdded: previous.itemsAdded,
        sessionsWithOrder: previous.sessionsWithOrder,
        conversionBps: previous.conversionBps,
        costUsd: previous.costUsd,
        failureBps: previous.failureBps,
      },
      daily: current.daily,
      hourly: current.hourly,
      intents: intentReport(range, current.intents, true, null),
      complaints: complaints.summary,
      // Agregat semua tenant aktif, hari UTC; tanpa rincian per menu.
      recommendations: await this.recommendations.report(
        tenants.map((tenant) => tenant.id),
        new Date(`${range.from}T00:00:00Z`),
        new Date(`${addDays(range.to, 1)}T00:00:00Z`),
      ),
      tenants: current.rows.map((row) => ({
        ...row,
        complaints: complaints.byTenant.get(row.tenantId) ?? 0,
        coPurchase: coPurchase.get(row.tenantId) ?? null,
      })),
    };
  }

  private async platformWindow(
    range: Range,
    tenants: RestaurantConfigEntity[],
  ) {
    const start = new Date(`${range.from}T00:00:00Z`);
    const end = new Date(`${addDays(range.to, 1)}T00:00:00Z`);
    const ids = tenants.map((tenant) => tenant.id);
    const metrics = ids.length
      ? await this.metrics.fetch({
          from: start,
          to: end,
          tenants: ids.map((id) => ({ id, timezone: 'UTC' })),
          combined: true,
        })
      : { tenants: [], combined: null };
    // Sesi berakhir pesanan dihitung DISTINCT per kelompok: sesi yang memesan
    // di dua hari tidak boleh terhitung dua kali di angka per tenant atau total.
    type SessionRows = Array<{ key: string | null; sessions: number }>;
    const [byTenantRows, byDayRows, totalRows]: [
      SessionRows,
      SessionRows,
      SessionRows,
    ] = ids.length
      ? await Promise.all([
          this.orderSessions(ids, start, end, '"tenant_id"'),
          this.orderSessions(
            ids,
            start,
            end,
            `to_char(("created_at" AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD')`,
          ),
          this.orderSessions(ids, start, end, null),
        ])
      : [[], [], []];
    const sessions = totalRows[0]?.sessions ?? 0;
    const byTenant = new Map(
      metrics.tenants.map((row) => [row.tenantId, row.totals]),
    );
    const tenantSessions = new Map(
      byTenantRows.map((row) => [row.key, row.sessions]),
    );
    return {
      rows: tenants.map((tenant) => ({
        tenantId: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        chatbotEnabled: tenant.chatbotEnabled,
        ...withOrders(
          byTenant.get(tenant.id) ?? emptyTotals(),
          tenantSessions.get(tenant.id) ?? 0,
        ),
      })),
      totals: withOrders(metrics.combined?.totals ?? emptyTotals(), sessions),
      daily: fillDays(
        range,
        metrics.combined ?? undefined,
        byDayRows.map((row) => ({
          date: row.key ?? '',
          sessions: row.sessions,
        })),
      ),
      hourly: metrics.combined?.hourly ?? emptyHours(),
      intents: metrics.combined?.intents ?? null,
    };
  }

  /**
   * Keluhan chat untuk Platform Admin: hanya angka per kategori dan per tenant,
   * tanpa ringkasan (rencana-intent.md 3.1, akses keluhan). Hari dalam UTC.
   */
  private async platformComplaints(
    range: Range,
    tenants: RestaurantConfigEntity[],
  ) {
    const byCategory = Object.fromEntries(
      Object.values(ChatComplaintCategory).map((category) => [category, 0]),
    ) as Record<ChatComplaintCategory, number>;
    const byTenant = new Map<string, number>();
    const ids = tenants.map((tenant) => tenant.id);
    const rows = ids.length
      ? ((await this.dataSource.query(
          `SELECT "tenant_id"::text AS "tenantId", "category",
                  count(*)::int AS "total",
                  count(*) FILTER (WHERE "status" = 'baru')::int AS "active"
           FROM "chat_complaints"
           WHERE "tenant_id" = ANY($1::uuid[])
             AND "created_at" >= $2 AND "created_at" < $3
           GROUP BY 1, 2`,
          [
            ids,
            new Date(`${range.from}T00:00:00Z`),
            new Date(`${addDays(range.to, 1)}T00:00:00Z`),
          ],
        )) as Array<{
          tenantId: string;
          category: ChatComplaintCategory;
          total: number;
          active: number;
        }>)
      : [];
    let total = 0;
    let active = 0;
    for (const row of rows) {
      byCategory[row.category] += row.total;
      byTenant.set(row.tenantId, (byTenant.get(row.tenantId) ?? 0) + row.total);
      total += row.total;
      active += row.active;
    }
    return { summary: { total, active, byCategory }, byTenant };
  }

  /** Jumlah sesi chat berbeda yang berakhir dengan pesanan, dikelompokkan bila diminta. */
  private async orderSessions(
    ids: string[],
    start: Date,
    end: Date,
    groupBy: string | null,
  ): Promise<Array<{ key: string | null; sessions: number }>> {
    return (await this.dataSource.query(
      `SELECT ${groupBy ?? 'NULL::text'} AS "key",
              count(DISTINCT "chat_session_id")::int AS "sessions"
       FROM "orders"
       WHERE "tenant_id" = ANY($1::uuid[]) AND "chat_session_id" IS NOT NULL
         AND "status" <> ALL($4::order_status[])
         AND "created_at" >= $2 AND "created_at" < $3
       ${groupBy ? 'GROUP BY 1' : ''}`,
      [ids, start, end, EXCLUDED_ORDER_STATUSES],
    )) as Array<{ key: string | null; sessions: number }>;
  }
}

function resolveRange(input: ReportingAssistantInput, today: string): Range {
  const range = { from: input.from ?? today, to: input.to ?? today };
  const oldest = addDays(today, 1 - ASSISTANT_REPORT_MAX_DAYS);
  if (range.from < oldest)
    throw new BadRequestException({
      code: 'ASSISTANT_RANGE_TOO_OLD',
      message: `Data percakapan hanya disimpan ${ASSISTANT_REPORT_MAX_DAYS} hari; pilih tanggal mulai ${oldest} atau setelahnya`,
    });
  return range;
}

function dates(range: Range): string[] {
  const result: string[] = [];
  for (let date = range.from; date <= range.to; date = addDays(date, 1))
    result.push(date);
  return result;
}

function emptyHours(): number[] {
  return Array.from({ length: 24 }, () => 0);
}

/** Semua tanggal dalam rentang terisi, termasuk hari tanpa percakapan. */
function fillDays(
  range: Range,
  metrics: ChatbotAggregate | undefined,
  orderDays: Array<{ date: string; sessions: number }>,
) {
  const daily = new Map((metrics?.daily ?? []).map((day) => [day.date, day]));
  const ordered = new Map(orderDays.map((day) => [day.date, day.sessions]));
  return dates(range).map((date) => ({
    date,
    conversations: daily.get(date)?.conversations ?? 0,
    messages: daily.get(date)?.messages ?? 0,
    itemsAdded: daily.get(date)?.itemsAdded ?? 0,
    costUsd: daily.get(date)?.costUsd ?? 0,
    sessionsWithOrder: ordered.get(date) ?? 0,
  }));
}

/**
 * Distribusi label intent (beta) dengan semua tanggal rentang terisi. Null bila
 * layanan AI belum mengirim label, agar dasbor tidak menampilkan angka nol palsu.
 */
function intentReport(
  range: Range,
  intents: ChatbotIntents | null,
  includeHealth: boolean,
  menuSessionsWithOrder: number | null,
) {
  if (!intents) return null;
  const byDay = new Map(intents.byDay.map((day) => [day.date, day.counts]));
  const menu = intents.menuQuestionSessions;
  return {
    version: intents.version,
    beta: intents.beta,
    byIntent: intents.byIntent,
    daily: dates(range).map((date) => ({
      date,
      counts: byDay.get(date) ?? emptyIntentCounts(),
    })),
    byIntentAny: intents.byIntentAny,
    infoTopics: intents.infoTopics,
    unanswered: intents.unanswered,
    // Id sesi tidak diteruskan ke klien; hanya jumlahnya.
    menuQuestions: menu && {
      sessions: menu.count,
      truncated: menu.truncated,
      withOrder: menuSessionsWithOrder,
      conversionBps:
        menuSessionsWithOrder === null
          ? null
          : ratioBps(menuSessionsWithOrder, menu.count),
    },
    ...(includeHealth ? { health: intents.health } : {}),
  };
}

function emptyTotals(): ChatbotMetricTotals {
  return {
    conversations: 0,
    messages: 0,
    quickReplyMessages: 0,
    itemsAdded: 0,
    failedTurns: 0,
    abortedTurns: 0,
    firstTextP50Ms: null,
    firstTextP95Ms: null,
    turnP95Ms: null,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
  };
}

function withOrders(totals: ChatbotMetricTotals, sessionsWithOrder: number) {
  return {
    ...totals,
    sessionsWithOrder,
    conversionBps: ratioBps(sessionsWithOrder, totals.conversations),
    failureBps: ratioBps(totals.failedTurns, totals.messages),
  };
}

/** Basis poin, dibatasi 100%: sesi bisa memesan di periode ini setelah chat di periode lain. */
function ratioBps(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return Math.min(10_000, Math.round((part * 10_000) / whole));
}
