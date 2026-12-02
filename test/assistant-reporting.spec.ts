import { BadRequestException, NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatbotMetricsClient } from '../src/chatbot/chatbot-metrics.client.js';
import { AssistantReportingService } from '../src/reporting/assistant-reporting.service.js';
import { reportingAssistantSchema } from '../src/reporting/reporting.schemas.js';

const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const URL_ = 'http://ai:8000';
const TOKEN = 'service-token-'.padEnd(40, 'x');

function totals(overrides: Record<string, number | null> = {}) {
  return {
    conversations: 4,
    messages: 10,
    quickReplyMessages: 3,
    itemsAdded: 6,
    failedTurns: 1,
    abortedTurns: 0,
    firstTextP50Ms: 2400,
    firstTextP95Ms: 4400,
    turnP95Ms: 7000,
    tokensIn: 9000,
    tokensOut: 300,
    costUsd: 0.01,
    ...overrides,
  };
}

function intentCounts(overrides: Record<string, number> = {}) {
  return {
    pemesanan: 5,
    tanya_menu: 2,
    info_resto: 1,
    keluhan: 1,
    sapaan_penutup: 1,
    di_luar_topik: 0,
    belum_berlabel: 0,
    ...overrides,
  };
}

function intents() {
  return {
    version: 'v1',
    beta: true,
    byIntent: intentCounts(),
    byDay: [{ date: '2026-11-22', counts: intentCounts() }],
    health: {
      bySource: { aturan: 6, model: 3, llm: 1 },
      modelConfidence: [0, 0, 0, 0, 0, 0, 0, 1, 0, 2],
      llmChecked: 1,
      modelLlmDisagreed: 1,
      tokensIn: 500,
      tokensOut: 20,
      costUsd: 0.0001,
    },
    byIntentAny: { pemesanan: 6, keluhan: 1, info_resto: 1 },
    infoTopics: { wifi: 1, promo: 0 },
    unanswered: { total: 1, byKey: { wifi: 1 } },
    menuQuestionSessions: {
      count: 4,
      truncated: false,
      sessionIds: ['s1', 's2', 's3', 's4'],
    },
  };
}

function tenantMetrics(tenantId: string, overrides = {}) {
  return {
    tenantId,
    totals: totals(overrides),
    daily: [
      {
        date: '2026-11-22',
        conversations: 4,
        messages: 10,
        itemsAdded: 6,
        costUsd: 0.01,
      },
    ],
    hourly: Array.from({ length: 24 }, (_, hour) => (hour === 12 ? 10 : 0)),
    intents: intents(),
  };
}

function client(configured = true) {
  const values: Record<string, string | undefined> = {
    CHATBOT_URL: configured ? URL_ : undefined,
    CHATBOT_SERVICE_TOKEN: configured ? TOKEN : undefined,
  };
  return new ChatbotMetricsClient({
    get: (key: string) => values[key],
  } as never);
}

describe('ChatbotMetricsClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts the range with the service token and parses tenants', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ tenants: [tenantMetrics(TENANT_A)] }),
      );

    const result = await client().fetch({
      from: new Date('2026-11-16T17:00:00Z'),
      to: new Date('2026-11-23T17:00:00Z'),
      tenants: [{ id: TENANT_A, timezone: 'Asia/Jakarta' }],
    });

    expect(result.tenants[0]?.totals.itemsAdded).toBe(6);
    const [url, init] = fetchSpy.mock.calls[0] as [URL, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url.href).toBe(`${URL_}/v1/internal/metrics`);
    expect(headers['X-Service-Token']).toBe(TOKEN);
    expect(JSON.parse(init.body as string)).toEqual({
      from: '2026-11-16T17:00:00.000Z',
      to: '2026-11-23T17:00:00.000Z',
      tenants: [{ id: TENANT_A, timezone: 'Asia/Jakarta' }],
      combined: false,
      includeSessions: false,
    });
    expect(result.combined).toBeNull();
  });

  it('splits more than 100 tenants and merges combined counts without percentiles', async () => {
    const { tenantId: _ignored, ...aggregate } = tenantMetrics(TENANT_A);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() =>
        Promise.resolve(Response.json({ tenants: [], combined: aggregate })),
      );
    const tenants = Array.from({ length: 150 }, (_, i) => ({
      id: `${i}`,
      timezone: 'UTC',
    }));

    const result = await client().fetch({
      from: new Date(),
      to: new Date(),
      tenants,
      combined: true,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result.combined?.totals).toMatchObject({
      conversations: 8,
      messages: 20,
      firstTextP95Ms: null,
    });
    expect(result.combined?.daily).toEqual([
      expect.objectContaining({ date: '2026-11-22', conversations: 8 }),
    ]);
    expect(result.combined?.hourly[12]).toBe(20);
  });

  it('merges intent counts across chunks and treats a missing part as unknown', async () => {
    const { tenantId: _ignored, ...aggregate } = tenantMetrics(TENANT_A);
    const { intents: _none, ...withoutIntents } = aggregate;
    const tenants = Array.from({ length: 150 }, (_, i) => ({
      id: `${i}`,
      timezone: 'UTC',
    }));
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(Response.json({ tenants: [], combined: aggregate })),
    );

    const merged = await client().fetch({
      from: new Date(),
      to: new Date(),
      tenants,
      combined: true,
    });

    expect(merged.combined?.intents?.byIntent.pemesanan).toBe(10);
    expect(merged.combined?.intents?.byDay).toEqual([
      {
        date: '2026-11-22',
        counts: intentCounts({
          pemesanan: 10,
          tanya_menu: 4,
          info_resto: 2,
          keluhan: 2,
          sapaan_penutup: 2,
        }),
      },
    ]);
    expect(merged.combined?.intents?.health.bySource.llm).toBe(2);
    expect(merged.combined?.intents?.health.modelConfidence[9]).toBe(4);
    expect(merged.combined?.intents?.infoTopics).toEqual({ wifi: 2, promo: 0 });
    expect(merged.combined?.intents?.menuQuestionSessions).toEqual({
      count: 8,
      truncated: false,
      sessionIds: null,
    });

    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ tenants: [], combined: aggregate }),
      )
      .mockResolvedValueOnce(
        Response.json({ tenants: [], combined: withoutIntents }),
      );
    const partial = await client().fetch({
      from: new Date(),
      to: new Date(),
      tenants,
      combined: true,
    });
    expect(partial.combined?.intents).toBeNull();
  });

  it('accepts an older AI service without intent labels', async () => {
    const { intents: _none, ...older } = tenantMetrics(TENANT_A);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({ tenants: [older] }),
    );
    const result = await client().fetch({
      from: new Date(),
      to: new Date(),
      tenants: [{ id: TENANT_A, timezone: 'UTC' }],
    });
    expect(result.tenants[0]?.intents).toBeNull();
  });

  it('maps unreachable, failing, or malformed upstreams to 503', async () => {
    const range = { from: new Date(), to: new Date(), tenants: [] };
    const cases = [
      () => Promise.reject(new TypeError('fetch failed')),
      () => Promise.resolve(new Response('nope', { status: 500 })),
      () => Promise.resolve(Response.json({ tenants: [{ tenantId: 'x' }] })),
      () => Promise.resolve(new Response('not json')),
    ];
    for (const respond of cases) {
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce(respond);
      await expect(
        client().fetch({
          ...range,
          tenants: [{ id: TENANT_A, timezone: 'UTC' }],
        }),
      ).rejects.toMatchObject({ response: { code: 'UPSTREAM_UNAVAILABLE' } });
    }
  });

  it('reports a missing configuration', async () => {
    await expect(
      client(false).fetch({ from: new Date(), to: new Date(), tenants: [] }),
    ).rejects.toMatchObject({ response: { code: 'CHATBOT_NOT_CONFIGURED' } });
  });
});

function aggregateOf(tenantId: string) {
  const { tenantId: _ignored, ...aggregate } = tenantMetrics(tenantId);
  return aggregate;
}

function service(options: {
  metrics?: unknown[];
  combined?: unknown;
  orderDays?: unknown[];
  orderTotal?: number;
  sessionsByTenant?: unknown[];
  sessionsByDay?: unknown[];
  tenants?: unknown[];
  missingTenant?: boolean;
  complaints?: unknown[];
  menuSessionsWithOrder?: number;
}) {
  const query = vi.fn((sql: string, _params?: unknown[]) => {
    if (sql.includes('"chat_session_id" = ANY'))
      return Promise.resolve([
        { sessions: options.menuSessionsWithOrder ?? 0 },
      ]);
    if (sql.includes('"chat_complaints"'))
      return Promise.resolve(options.complaints ?? []);
    if (sql.includes('AS "start"'))
      return Promise.resolve([
        {
          start: new Date('2026-11-16T17:00:00Z'),
          end: new Date('2026-11-23T17:00:00Z'),
        },
      ]);
    if (sql.includes('AS "key"')) {
      if (sql.includes('"tenant_id" AS "key"'))
        return Promise.resolve(options.sessionsByTenant ?? []);
      if (sql.includes('NULL::text'))
        return Promise.resolve([
          { key: null, sessions: options.orderTotal ?? 0 },
        ]);
      return Promise.resolve(options.sessionsByDay ?? []);
    }
    if (sql.includes('GROUP BY 1'))
      return Promise.resolve(options.orderDays ?? []);
    return Promise.resolve([{ sessions: options.orderTotal ?? 0 }]);
  });
  const tenant = {
    id: TENANT_A,
    name: 'Banyu Bening',
    slug: 'banyu-bening',
    timezone: 'Asia/Jakarta',
    chatbotEnabled: true,
  };
  const dataSource = {
    query,
    getRepository: () => ({
      findOneBy: () => Promise.resolve(options.missingTenant ? null : tenant),
      find: () => Promise.resolve(options.tenants ?? [tenant]),
    }),
  };
  const metrics = {
    fetch: vi.fn().mockResolvedValue({
      tenants: options.metrics ?? [tenantMetrics(TENANT_A)],
      combined: options.combined ?? null,
    }),
  };
  return {
    service: new AssistantReportingService(
      dataSource as never,
      metrics as never,
      {
        report: vi.fn().mockResolvedValue(null),
        coPurchaseStatus: vi.fn().mockResolvedValue([]),
      } as never,
    ),
    metrics,
    query,
  };
}

describe('AssistantReportingService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fills every day of the range and joins order attribution', async () => {
    vi.useFakeTimers({
      now: new Date('2026-11-23T05:00:00Z'),
      toFake: ['Date'],
    });
    const {
      service: subject,
      metrics,
      query,
    } = service({
      orderDays: [{ date: '2026-11-22', sessions: 2 }],
      orderTotal: 3,
      menuSessionsWithOrder: 1,
    });

    const report = await subject.owner(TENANT_A, {
      from: '2026-11-17',
      to: '2026-11-23',
    });

    expect(metrics.fetch).toHaveBeenCalledWith({
      from: new Date('2026-11-16T17:00:00Z'),
      to: new Date('2026-11-23T17:00:00Z'),
      tenants: [{ id: TENANT_A, timezone: 'Asia/Jakarta' }],
      includeSessions: true,
    });
    expect(report.daily.map((day) => day.date)).toEqual([
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
      '2026-11-21',
      '2026-11-22',
      '2026-11-23',
    ]);
    expect(report.daily[5]).toMatchObject({
      conversations: 4,
      itemsAdded: 6,
      sessionsWithOrder: 2,
    });
    expect(report.daily[0]).toMatchObject({ conversations: 0, costUsd: 0 });
    expect(report.totals).toMatchObject({
      sessionsWithOrder: 3,
      conversionBps: 7500,
      failureBps: 1000,
    });
    expect(report.retentionDays).toBe(30);
    expect(report.hourly[12]).toBe(10);
    // Owner dan Admin tenant: distribusi label bertanda beta, tanpa kesehatan model.
    expect(report.intents).toMatchObject({ version: 'v1', beta: true });
    expect(report.intents?.byIntent.keluhan).toBe(1);
    expect(report.intents?.daily).toHaveLength(7);
    expect(report.intents?.daily[5]?.counts.pemesanan).toBe(5);
    expect(report.intents?.daily[0]?.counts.pemesanan).toBe(0);
    expect(report.intents).not.toHaveProperty('health');
    // Sesi bertanya menu dicocokkan dengan pesanan; id sesi tidak sampai ke klien.
    expect(report.intents?.menuQuestions).toEqual({
      sessions: 4,
      truncated: false,
      withOrder: 1,
      conversionBps: 2500,
    });
    expect(JSON.stringify(report)).not.toContain('s1');
    expect(report.intents?.infoTopics).toEqual({ wifi: 1, promo: 0 });
    expect(report.intents?.unanswered?.total).toBe(1);
    expect(report.intents?.byIntentAny?.pemesanan).toBe(6);
    const menuQuery = query.mock.calls.find(([sql]) =>
      sql.includes('"chat_session_id" = ANY'),
    );
    expect(menuQuery?.[1]?.[1]).toEqual(['s1', 's2', 's3', 's4']);
  });

  it('passes the beta flag from the AI service, defaulting to beta', async () => {
    vi.useFakeTimers({
      now: new Date('2026-11-23T05:00:00Z'),
      toFake: ['Date'],
    });
    const released = tenantMetrics(TENANT_A);
    const { service: subject } = service({
      metrics: [{ ...released, intents: { ...released.intents, beta: false } }],
    });
    expect((await subject.owner(TENANT_A, {})).intents?.beta).toBe(false);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({ tenants: [tenantMetrics(TENANT_A)] }),
    );
    const parsed = await client().fetch({
      from: new Date(),
      to: new Date(),
      tenants: [{ id: TENANT_A, timezone: 'UTC' }],
    });
    expect(parsed.tenants[0]?.intents?.beta).toBe(true);
    vi.restoreAllMocks();
  });

  it('returns null intents when the AI service has no labels yet', async () => {
    vi.useFakeTimers({
      now: new Date('2026-11-23T05:00:00Z'),
      toFake: ['Date'],
    });
    const { intents: _none, ...older } = tenantMetrics(TENANT_A);
    const { service: subject } = service({
      metrics: [{ ...older, intents: null }],
    });

    const report = await subject.owner(TENANT_A, {});

    expect(report.intents).toBeNull();
  });

  it('defaults to today and caps conversion at 100%', async () => {
    vi.useFakeTimers({
      now: new Date('2026-11-23T05:00:00Z'),
      toFake: ['Date'],
    });
    const { service: subject } = service({ orderTotal: 9 });

    const report = await subject.owner(TENANT_A, {});

    expect(report.period).toEqual({
      from: '2026-11-23',
      to: '2026-11-23',
      timezone: 'Asia/Jakarta',
    });
    expect(report.totals.conversionBps).toBe(10_000);
  });

  it('rejects ranges older than the 30 day chat retention', async () => {
    vi.useFakeTimers({
      now: new Date('2026-11-23T05:00:00Z'),
      toFake: ['Date'],
    });
    const { service: subject } = service({});

    await expect(
      subject.owner(TENANT_A, { from: '2026-10-24', to: '2026-10-30' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      subject.owner(TENANT_A, { from: '2026-10-25', to: '2026-11-23' }),
    ).resolves.toBeDefined();
  });

  it('sums active tenants for Platform Admin in UTC days with a previous period', async () => {
    vi.useFakeTimers({
      now: new Date('2026-11-23T05:00:00Z'),
      toFake: ['Date'],
    });
    const tenants = [
      { id: TENANT_A, name: 'A', slug: 'a', chatbotEnabled: true },
      { id: TENANT_B, name: 'B', slug: 'b', chatbotEnabled: false },
    ];
    const { service: subject, metrics } = service({
      tenants,
      metrics: [tenantMetrics(TENANT_A)],
      combined: aggregateOf(TENANT_A),
      sessionsByTenant: [{ key: TENANT_A, sessions: 2 }],
      sessionsByDay: [{ key: '2026-11-22', sessions: 2 }],
      orderTotal: 2,
      complaints: [
        { tenantId: TENANT_A, category: 'lama', total: 2, active: 1 },
        {
          tenantId: TENANT_A,
          category: 'kualitas_makanan',
          total: 1,
          active: 0,
        },
      ],
    });

    const report = await subject.platform({
      from: '2026-11-17',
      to: '2026-11-23',
    });

    expect(metrics.fetch).toHaveBeenCalledWith({
      from: new Date('2026-11-17T00:00:00Z'),
      to: new Date('2026-11-24T00:00:00Z'),
      tenants: [
        { id: TENANT_A, timezone: 'UTC' },
        { id: TENANT_B, timezone: 'UTC' },
      ],
      combined: true,
    });
    // Periode pembanding 7 hari sebelumnya masih dalam masa simpan.
    expect(metrics.fetch).toHaveBeenCalledWith(
      expect.objectContaining({
        from: new Date('2026-11-10T00:00:00Z'),
        to: new Date('2026-11-17T00:00:00Z'),
      }),
    );
    expect(report.totals).toMatchObject({
      tenants: 2,
      tenantsWithChatbot: 1,
      conversations: 4,
      sessionsWithOrder: 2,
      conversionBps: 5000,
      firstTextP95Ms: 4400,
    });
    expect(report.previous).toMatchObject({
      from: '2026-11-10',
      to: '2026-11-16',
      conversations: 4,
    });
    expect(report.daily).toHaveLength(7);
    expect(report.daily[5]).toMatchObject({
      date: '2026-11-22',
      conversations: 4,
      sessionsWithOrder: 2,
    });
    expect(report.hourly[12]).toBe(10);
    expect(report.tenants[0]).toMatchObject({ sessionsWithOrder: 2 });
    expect(report.intents?.health?.llmChecked).toBe(1);
    expect(report.intents?.menuQuestions?.withOrder).toBeNull();
    expect(report.complaints).toEqual({
      total: 3,
      active: 1,
      byCategory: {
        lama: 2,
        salah_pesanan: 0,
        kualitas_makanan: 1,
        pelayanan: 0,
        lainnya: 0,
      },
    });
    expect(report.tenants[0]).toMatchObject({ complaints: 3 });
    expect(report.tenants[1]).toMatchObject({ complaints: 0 });
    expect(JSON.stringify(report)).not.toContain('summary');
    expect(report.intents?.daily).toHaveLength(7);
    expect(report.tenants[1]).toMatchObject({
      tenantId: TENANT_B,
      conversations: 0,
      conversionBps: null,
    });
  });

  it('skips the previous period once it falls outside chat retention', async () => {
    vi.useFakeTimers({
      now: new Date('2026-11-23T05:00:00Z'),
      toFake: ['Date'],
    });
    const { service: subject, metrics } = service({});

    const report = await subject.platform({
      from: '2026-11-04',
      to: '2026-11-23',
    });

    expect(report.previous).toBeNull();
    expect(metrics.fetch).toHaveBeenCalledOnce();
  });

  it('returns one tenant in its own timezone for Platform Admin', async () => {
    vi.useFakeTimers({
      now: new Date('2026-11-23T05:00:00Z'),
      toFake: ['Date'],
    });
    const { service: subject } = service({});

    const report = await subject.platformTenant(TENANT_A, {
      from: '2026-11-17',
      to: '2026-11-23',
    });

    expect(report.tenant).toEqual({
      id: TENANT_A,
      name: 'Banyu Bening',
      slug: 'banyu-bening',
    });
    expect(report.period.timezone).toBe('Asia/Jakarta');
    expect(report.intents?.health?.bySource).toEqual({
      aturan: 6,
      model: 3,
      llm: 1,
    });
    await expect(
      service({ missingTenant: true }).service.platformTenant(TENANT_B, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('reportingAssistantSchema', () => {
  it('allows at most 30 days', () => {
    expect(
      reportingAssistantSchema.safeParse({
        from: '2026-10-25',
        to: '2026-11-23',
      }).success,
    ).toBe(true);
    expect(
      reportingAssistantSchema.safeParse({
        from: '2026-10-24',
        to: '2026-11-23',
      }).success,
    ).toBe(false);
  });
});
