import { NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BREAKER_FAILURES,
  RecommendationClient,
  RecommendationUnavailableError,
} from '../src/recommendation/recommendation.client.js';
import type { RecommendationSignals } from '../src/recommendation/recommendation-signals.service.js';
import {
  HOLDOUT_PERCENT,
  inHoldout,
  RecommendationService,
} from '../src/recommendation/recommendation.service.js';
import { publicRecommendationQuerySchema } from '../src/recommendation/recommendation.schemas.js';

const TENANT = { tenantId: 'tenant-a', timezone: 'Asia/Jakarta' };
const NOON = new Date('2026-12-02T05:30:00Z'); // 12.30 WIB = siang
const ids = {
  gurame: '11111111-1111-4111-8111-111111111111',
  teh: '22222222-2222-4222-8222-222222222222',
  jeruk: '33333333-3333-4333-8333-333333333333',
  habis: '44444444-4444-4444-8444-444444444444',
  mika: '55555555-5555-4555-8555-555555555555',
};

function signals(): RecommendationSignals {
  const popular = (siang: number) => ({ pagi: 0, siang, sore: 0, malam: 0 });
  return {
    timezone: 'Asia/Jakarta',
    catalog: [
      {
        id: ids.gurame,
        name: 'Gurame',
        categoryId: 'c1',
        role: 'utama',
        price: 50000,
        available: true,
        featured: false,
        marginPercentile: null,
        popularity: popular(1),
      },
      {
        id: ids.teh,
        name: 'Teh',
        categoryId: 'c2',
        role: 'minuman',
        price: 5000,
        available: true,
        featured: false,
        marginPercentile: null,
        popularity: popular(0.8),
      },
      {
        id: ids.jeruk,
        name: 'Jeruk',
        categoryId: 'c2',
        role: 'minuman',
        price: 8000,
        available: true,
        featured: false,
        marginPercentile: null,
        popularity: popular(0.5),
      },
      {
        id: ids.habis,
        name: 'Habis',
        categoryId: 'c2',
        role: 'minuman',
        price: 8000,
        available: false,
        featured: false,
        marginPercentile: null,
        popularity: popular(0.9),
      },
      {
        id: ids.mika,
        name: 'Mika',
        categoryId: 'c3',
        role: 'lainnya',
        price: 2000,
        available: true,
        featured: false,
        marginPercentile: null,
        popularity: popular(0.95),
      },
    ],
    companions: {},
    coPurchase: { active: false, multiItemOrders: 0, pairs: [] },
  };
}

function service(client: Partial<RecommendationClient>) {
  return new RecommendationService(
    {} as never,
    { forTenant: vi.fn().mockResolvedValue(signals()) } as never,
    client as RecommendationClient,
  );
}

describe('RecommendationService', () => {
  it('passes catalog and context to the AI service and re-filters its answer', async () => {
    const recommend = vi.fn().mockResolvedValue({
      version: 'rec-v1',
      items: [
        { menuItemId: ids.habis, source: 'kategori', anchor: null, score: 1 },
        {
          menuItemId: ids.gurame,
          source: 'kategori',
          anchor: null,
          score: 0.9,
        },
        {
          menuItemId: ids.teh,
          source: 'kurasi',
          anchor: ids.gurame,
          score: 0.8,
        },
      ],
    });
    const result = await service({ recommend }).recommend(
      TENANT,
      { surface: 'keranjang', cart: [ids.gurame] },
      NOON,
    );

    const sent = recommend.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sent).toMatchObject({
      tenantId: 'tenant-a',
      surface: 'keranjang',
      limit: 3,
      mealTime: 'siang',
      cart: [ids.gurame],
    });
    // Menu habis dan menu di keranjang tetap disaring walau dikirim layanan AI.
    expect(result.items).toEqual([
      { menuItemId: ids.teh, source: 'kurasi', anchor: ids.gurame },
    ]);
    expect(result.holdout).toBe(false);
    expect(result.mealTime).toBe('siang');
  });

  it('falls back to best sellers without unavailable, cart, or never-recommended items', async () => {
    const recommend = vi
      .fn()
      .mockRejectedValue(new RecommendationUnavailableError('TimeoutError'));
    const result = await service({ recommend }).recommend(
      TENANT,
      { surface: 'keranjang', cart: [ids.gurame] },
      NOON,
    );
    expect(result.items).toEqual([
      { menuItemId: ids.teh, source: 'terlaris_cadangan', anchor: null },
      { menuItemId: ids.jeruk, source: 'terlaris_cadangan', anchor: null },
    ]);
  });

  it('gives holdout sessions nothing on proactive surfaces only', async () => {
    const recommend = vi
      .fn()
      .mockResolvedValue({ version: 'rec-v1', items: [] });
    const subject = service({ recommend });
    const holdoutKey = Array.from(
      { length: 200 },
      (_, i) => `sesi-${i}-abcdef`,
    ).find((key) => inHoldout(TENANT.tenantId, key))!;
    const hidden = await subject.recommend(TENANT, {
      surface: 'keranjang',
      cart: [],
      sessionKey: holdoutKey,
    });
    expect(hidden).toMatchObject({ holdout: true, items: [] });
    expect(recommend).not.toHaveBeenCalled();
    // Permintaan eksplisit (chat, kasir) tetap dilayani.
    const chat = await subject.recommend(TENANT, {
      surface: 'chat',
      cart: [],
      sessionKey: holdoutKey,
    });
    expect(chat.holdout).toBe(false);
  });

  it('assigns about ten percent of sessions to holdout, stably', () => {
    const keys = Array.from({ length: 4000 }, (_, i) => `sesi-${i}-xyz123`);
    const share =
      keys.filter((key) => inHoldout('tenant-a', key)).length / keys.length;
    expect(share).toBeGreaterThan(HOLDOUT_PERCENT / 100 - 0.02);
    expect(share).toBeLessThan(HOLDOUT_PERCENT / 100 + 0.02);
    expect(inHoldout('tenant-a', keys[7]!)).toBe(
      inHoldout('tenant-a', keys[7]!),
    );
  });

  it('returns not found for unknown or inactive tables', async () => {
    const subject = new RecommendationService(
      {
        getRepository: () => ({
          findOne: () => Promise.resolve(null),
          findOneBy: () => Promise.resolve(null),
        }),
      } as never,
      {} as never,
      {} as never,
    );
    await expect(subject.tenantForTable('x'.repeat(40))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('RecommendationClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function client(configured = true) {
    const values: Record<string, string | undefined> = {
      CHATBOT_URL: configured ? 'http://ai:8000' : undefined,
      CHATBOT_SERVICE_TOKEN: configured ? 'token'.padEnd(40, 'x') : undefined,
    };
    return new RecommendationClient({
      get: (key: string) => values[key],
    } as never);
  }

  it('posts with the service token and a short timeout', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ version: 'rec-v1', items: [] }));
    await client().recommend({ tenantId: 'a' });
    const [url, init] = fetchSpy.mock.calls[0] as [URL, RequestInit];
    expect(url.href).toBe(
      'http://ai:8000/v1/internal/recommendation/recommend',
    );
    expect((init.headers as Record<string, string>)['X-Service-Token']).toBe(
      'token'.padEnd(40, 'x'),
    );
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('opens the circuit after repeated failures and retries after the cooldown', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const subject = client();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('down', { status: 503 }));
    for (let i = 0; i < BREAKER_FAILURES; i += 1)
      await expect(subject.recommend({})).rejects.toBeInstanceOf(
        RecommendationUnavailableError,
      );
    await expect(subject.recommend({})).rejects.toThrow('circuit_open');
    expect(fetchSpy).toHaveBeenCalledTimes(BREAKER_FAILURES);

    vi.setSystemTime(Date.now() + 31_000);
    fetchSpy.mockResolvedValueOnce(
      Response.json({ version: 'rec-v1', items: [] }),
    );
    await expect(subject.recommend({})).resolves.toEqual({
      version: 'rec-v1',
      items: [],
    });
  });

  it('rejects malformed answers and a missing configuration', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({ items: [{ menuItemId: 'x', source: 'rahasia' }] }),
    );
    await expect(client().recommend({})).rejects.toBeInstanceOf(
      RecommendationUnavailableError,
    );
    await expect(client(false).recommend({})).rejects.toThrow('not_configured');
  });
});

describe('publicRecommendationQuerySchema', () => {
  it('parses a comma-separated cart and rejects bad session keys', () => {
    const parsed = publicRecommendationQuerySchema.parse({
      surface: 'keranjang',
      cart: `${ids.gurame},${ids.teh},${ids.gurame}`,
      session: 'tab_abc12345',
    });
    expect(parsed.cart).toEqual([ids.gurame, ids.teh]);
    expect(
      publicRecommendationQuerySchema.safeParse({ surface: 'kasir' }).success,
    ).toBe(false);
    expect(
      publicRecommendationQuerySchema.safeParse({
        surface: 'menu',
        session: 'bad session!',
      }).success,
    ).toBe(false);
  });
});
