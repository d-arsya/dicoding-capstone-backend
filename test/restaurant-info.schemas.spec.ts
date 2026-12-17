import { describe, expect, it } from 'vitest';
import {
  restaurantInfoPutSchema,
  taxRateCreateSchema,
} from '../src/restaurant/restaurant.schemas.js';

function info(overrides: Record<string, unknown> = {}) {
  return {
    weeklyHours: {},
    closures: [],
    wifiSsid: null,
    wifiPassword: null,
    wifiPasswordHidden: false,
    reservationAccepted: null,
    reservationContact: null,
    reservationNote: '',
    halalStatus: 'unknown',
    takeawayAvailable: null,
    outsideFoodAllowed: null,
    policyNote: '',
    facilities: [],
    facilityNote: '',
    ...overrides,
  };
}

function issues(overrides: Record<string, unknown>) {
  const result = restaurantInfoPutSchema.safeParse(info(overrides));
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('restaurant info schema', () => {
  it('sorts sessions and closures and turns empty text into null', () => {
    const parsed = restaurantInfoPutSchema.parse(
      info({
        weeklyHours: {
          mon: [
            { open: '17:00', close: '22:00' },
            { open: '10:00', close: '14:00' },
          ],
          sun: [],
        },
        closures: [
          { date: '2026-12-31', note: ' Tahun baru ' },
          { date: '2026-12-25' },
        ],
        wifiSsid: '  ',
      }),
    );

    expect(parsed.weeklyHours.mon?.map((session) => session.open)).toEqual([
      '10:00',
      '17:00',
    ]);
    expect(parsed.weeklyHours.sun).toEqual([]);
    expect(parsed.closures).toEqual([
      { date: '2026-12-25', note: '' },
      { date: '2026-12-31', note: 'Tahun baru' },
    ]);
    expect(parsed.wifiSsid).toBeNull();
  });

  it('accepts sessions past midnight that end before the next day opens', () => {
    expect(
      issues({
        weeklyHours: {
          sat: [{ open: '16:00', close: '02:00' }],
          sun: [{ open: '10:00', close: '22:00' }],
        },
      }),
    ).toEqual([]);
  });

  it('rejects overlapping sessions, including overnight spillover', () => {
    expect(
      issues({
        weeklyHours: {
          mon: [
            { open: '10:00', close: '15:00' },
            { open: '14:00', close: '22:00' },
          ],
        },
      }),
    ).toEqual(['weeklyHours.mon.1']);
    expect(
      issues({
        weeklyHours: {
          sat: [{ open: '16:00', close: '03:00' }],
          sun: [{ open: '02:00', close: '10:00' }],
        },
      }),
    ).toEqual(['weeklyHours.sun.0']);
    // Minggu malam yang lewat tengah malam menimpa Senin pagi.
    expect(
      issues({
        weeklyHours: {
          mon: [{ open: '01:00', close: '10:00' }],
          sun: [{ open: '20:00', close: '02:00' }],
        },
      }),
    ).toEqual(['weeklyHours.mon.0']);
  });

  it('rejects identical open and close, bad times, and too many sessions', () => {
    expect(
      issues({ weeklyHours: { mon: [{ open: '10:00', close: '10:00' }] } }),
    ).toEqual(['weeklyHours.mon.0.close']);
    expect(
      issues({ weeklyHours: { mon: [{ open: '24:00', close: '10:00' }] } }),
    ).toEqual(['weeklyHours.mon.0.open']);
    expect(
      issues({
        weeklyHours: {
          mon: [
            { open: '06:00', close: '08:00' },
            { open: '09:00', close: '11:00' },
            { open: '12:00', close: '14:00' },
            { open: '15:00', close: '17:00' },
          ],
        },
      }),
    ).toEqual(['weeklyHours.mon']);
  });

  it('rejects duplicate closures, duplicate facilities, and unknown fields', () => {
    expect(
      issues({
        closures: [{ date: '2026-12-25' }, { date: '2026-12-25' }],
      }),
    ).toEqual(['closures']);
    expect(issues({ facilities: ['parking', 'parking'] })).toEqual([
      'facilities',
    ]);
    expect(issues({ facilities: ['pool'] })).toEqual(['facilities.0']);
    expect(issues({ promo: 'gratis' })).toEqual(['']);
  });
});

describe('tax rate schema', () => {
  it('accepts 0-10000 bps and rejects missing, negative, decimal, or over-100% rates', () => {
    expect(taxRateCreateSchema.parse({ rateBps: 0 })).toEqual({ rateBps: 0 });
    expect(taxRateCreateSchema.parse({ rateBps: 10_000 })).toEqual({
      rateBps: 10_000,
    });
    expect(() => taxRateCreateSchema.parse({})).toThrow();
    expect(() => taxRateCreateSchema.parse({ rateBps: -1 })).toThrow();
    expect(() => taxRateCreateSchema.parse({ rateBps: 15_000 })).toThrow();
    expect(() => taxRateCreateSchema.parse({ rateBps: 1050.5 })).toThrow();
  });
});
