import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatbotService } from '../src/chatbot/chatbot.service.js';

const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function menu() {
  const item = (id: string, effectiveAvailable = true) => ({
    id,
    name: id,
    description: null,
    price: 10000,
    effectiveAvailable,
    optionGroups: [],
  });
  return [
    {
      id: 'category-food',
      name: 'Makanan',
      items: [item('nasi-goreng'), item('mie-goreng', false)],
    },
    { id: 'category-drink', name: 'Minuman', items: [item('es-teh')] },
  ];
}

function restaurantInfo(overrides: Record<string, unknown> = {}) {
  return {
    weeklyHours: { mon: [{ open: '10:00', close: '22:00' }] },
    closures: [
      { date: '2026-11-25', note: 'Renovasi' },
      { date: '2027-03-01', note: 'Jauh di depan' },
    ],
    wifiSsid: 'BanyuBening-Guest',
    wifiPassword: 'rahasia123',
    wifiPasswordHidden: true,
    reservationAccepted: true,
    reservationContact: '08123',
    reservationNote: 'minimal H-1',
    halalStatus: 'yes',
    takeawayAvailable: true,
    outsideFoodAllowed: null,
    policyNote: '',
    facilities: ['parking'],
    facilityNote: '',
    updatedAt: null,
    ...overrides,
  };
}

function createService(orderCount: number) {
  const query = vi
    .fn()
    .mockResolvedValueOnce([{ count: orderCount }])
    .mockResolvedValueOnce([
      { menuItemId: 'mie-goreng' },
      { menuItemId: 'es-teh' },
      { menuItemId: 'deleted-item' },
      { menuItemId: 'nasi-goreng' },
    ]);
  const getChatbotMenu = vi.fn().mockResolvedValue(menu());
  const getCurrentTaxRate = vi.fn().mockResolvedValue({ rateBps: 1100 });
  const getInfo = vi.fn().mockResolvedValue(restaurantInfo());
  const isQrisEnabled = vi.fn().mockReturnValue(false);
  const service = new ChatbotService(
    { query } as never,
    { getChatbotMenu } as never,
    { getCurrentTaxRate, getInfo, isQrisEnabled } as never,
  );
  const session = {
    sessionId: 'session',
    tenant: {
      id: TENANT_A,
      name: 'Banyu Bening',
      city: 'Salatiga',
      timezone: 'Asia/Jakarta',
      qrisStorageKey: null,
      qrisPayload: null,
      chatbotKnowledge: 'Buka 10.00-22.00',
    },
    table: { code: 'M01', name: 'Meja 01' },
  };
  return {
    service,
    session,
    query,
    getChatbotMenu,
    getCurrentTaxRate,
    getInfo,
  };
}

describe('ChatbotService context', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns tenant data scoped by the session and filters best sellers by availability', async () => {
    const { service, session, query, getChatbotMenu } = createService(25);

    const context = await service.getContext(session as never);

    expect(getChatbotMenu).toHaveBeenCalledWith(TENANT_A);
    expect(query.mock.calls.every((call) => call[1][0] === TENANT_A)).toBe(
      true,
    );
    expect(context.tenant).toMatchObject({
      name: 'Banyu Bening',
      taxRateBps: 1100,
      knowledge: 'Buka 10.00-22.00',
      paymentMethods: [
        { method: 'cash', enabled: true },
        { method: 'qris', enabled: false },
      ],
    });
    expect(context.table).toEqual({ code: 'M01', name: 'Meja 01' });
    // Menu habis dan menu yang tidak ada lagi di katalog tidak ditawarkan.
    expect(context.bestSellers).toEqual(['es-teh', 'nasi-goreng']);
  });

  it('offers no best sellers while order data is below the threshold', async () => {
    const { service, session, query } = createService(19);

    const context = await service.getContext(session as never);

    expect(context.bestSellers).toEqual([]);
    expect(query).toHaveBeenCalledOnce();
  });

  it('caches the ranking per tenant', async () => {
    const { service, session, query } = createService(25);

    await service.getContext(session as never);
    await service.getContext(session as never);

    expect(query).toHaveBeenCalledTimes(2);
  });

  it('sends structured info and opening status without a hidden wifi password', async () => {
    // Senin 23 Nov 2026 18:30 WIB.
    vi.useFakeTimers({ now: new Date('2026-11-23T11:30:00Z') });
    const { service, session, getInfo } = createService(25);

    const context = await service.getContext(session as never);

    expect(getInfo).toHaveBeenCalledWith(TENANT_A);
    expect(context.tenant.info.wifi).toEqual({
      ssid: 'BanyuBening-Guest',
      password: null,
      passwordHidden: true,
    });
    expect(JSON.stringify(context)).not.toContain('rahasia123');
    expect(context.tenant.info.upcomingClosures).toEqual([
      { date: '2026-11-25', note: 'Renovasi' },
    ]);
    expect(context.tenant.openingStatus).toMatchObject({
      configured: true,
      isOpen: true,
      closesAt: '2026-11-23T22:00:00+07:00',
    });
  });

  it('shares a visible wifi password and omits wifi when no network is set', async () => {
    const { service, session, getInfo } = createService(25);
    getInfo.mockResolvedValueOnce(
      restaurantInfo({ wifiPasswordHidden: false }),
    );
    const visible = await service.getContext(session as never);
    expect(visible.tenant.info.wifi?.password).toBe('rahasia123');

    getInfo.mockResolvedValueOnce(restaurantInfo({ wifiSsid: null }));
    const none = await service.getContext(session as never);
    expect(none.tenant.info.wifi).toBeNull();
  });

  it('fails clearly when the tenant tax rate is not configured', async () => {
    const { service, session, getCurrentTaxRate } = createService(25);
    getCurrentTaxRate.mockResolvedValueOnce(null);

    await expect(service.getContext(session as never)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
