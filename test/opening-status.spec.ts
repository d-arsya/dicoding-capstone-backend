import { describe, expect, it } from 'vitest';
import {
  computeOpeningStatus,
  upcomingClosures,
} from '../src/restaurant/opening-status.js';
import type { WeeklyHours } from '../src/restaurant/restaurant.schemas.js';

const JAKARTA = 'Asia/Jakarta';
// Senin 23 November 2026; Sabtu 28, Minggu 29, Senin 30.
const at = (local: string, offset = '+07:00') => new Date(`${local}${offset}`);

describe('computeOpeningStatus', () => {
  it('is open during a session and reports when it closes', () => {
    const status = computeOpeningStatus(
      { mon: [{ open: '10:00', close: '22:00' }] },
      [],
      JAKARTA,
      at('2026-11-23T18:30:00'),
    );

    expect(status).toEqual({
      configured: true,
      isOpen: true,
      localNow: '2026-11-23T18:30:00+07:00',
      closesAt: '2026-11-23T22:00:00+07:00',
      nextOpenAt: null,
      reason: null,
      closureNote: null,
    });
  });

  it('is closed during a break between two sessions', () => {
    const status = computeOpeningStatus(
      {
        mon: [
          { open: '10:00', close: '14:00' },
          { open: '17:00', close: '22:00' },
        ],
      },
      [],
      JAKARTA,
      at('2026-11-23T15:00:00'),
    );

    expect(status).toMatchObject({
      isOpen: false,
      reason: 'outside_hours',
      nextOpenAt: '2026-11-23T17:00:00+07:00',
    });
  });

  it('keeps a session open past midnight into the next day', () => {
    const hours: WeeklyHours = { sat: [{ open: '16:00', close: '02:00' }] };

    expect(
      computeOpeningStatus(hours, [], JAKARTA, at('2026-11-28T23:30:00')),
    ).toMatchObject({ isOpen: true, closesAt: '2026-11-29T02:00:00+07:00' });
    expect(
      computeOpeningStatus(hours, [], JAKARTA, at('2026-11-29T01:30:00')),
    ).toMatchObject({ isOpen: true, closesAt: '2026-11-29T02:00:00+07:00' });
    expect(
      computeOpeningStatus(hours, [], JAKARTA, at('2026-11-29T02:30:00')),
    ).toMatchObject({
      isOpen: false,
      nextOpenAt: '2026-12-05T16:00:00+07:00',
    });
  });

  it('treats back-to-back sessions across midnight as one opening', () => {
    const status = computeOpeningStatus(
      {
        sat: [{ open: '16:00', close: '00:00' }],
        sun: [{ open: '00:00', close: '02:00' }],
      },
      [],
      JAKARTA,
      at('2026-11-28T23:00:00'),
    );

    expect(status.closesAt).toBe('2026-11-29T02:00:00+07:00');
  });

  it('closes on a special closure day and skips to the next session', () => {
    const status = computeOpeningStatus(
      { mon: [{ open: '10:00', close: '22:00' }] },
      [{ date: '2026-11-23', note: 'Renovasi' }],
      JAKARTA,
      at('2026-11-23T12:00:00'),
    );

    expect(status).toMatchObject({
      isOpen: false,
      reason: 'closure',
      closureNote: 'Renovasi',
      nextOpenAt: '2026-11-30T10:00:00+07:00',
    });
  });

  it('lets an overnight session finish on the morning of a closure day', () => {
    const status = computeOpeningStatus(
      { sat: [{ open: '16:00', close: '02:00' }] },
      [{ date: '2026-11-29', note: '' }],
      JAKARTA,
      at('2026-11-29T01:00:00'),
    );

    expect(status).toMatchObject({ isOpen: true, reason: null });
  });

  it('skips days marked closed when looking for the next opening', () => {
    const status = computeOpeningStatus(
      {
        mon: [{ open: '10:00', close: '22:00' }],
        tue: [],
        wed: [],
        thu: [],
        fri: [],
        sat: [],
        sun: [],
      },
      [],
      JAKARTA,
      at('2026-11-23T23:00:00'),
    );

    expect(status).toMatchObject({
      isOpen: false,
      reason: 'outside_hours',
      nextOpenAt: '2026-11-30T10:00:00+07:00',
    });
  });

  it('reports an unconfigured schedule without guessing', () => {
    const status = computeOpeningStatus(
      {},
      [],
      JAKARTA,
      at('2026-11-23T12:00:00'),
    );

    expect(status).toMatchObject({
      configured: false,
      isOpen: null,
      localNow: '2026-11-23T12:00:00+07:00',
      reason: null,
    });
  });

  it('uses the tenant timezone and its offset', () => {
    const hours: WeeklyHours = { mon: [{ open: '09:00', close: '17:00' }] };

    expect(
      computeOpeningStatus(
        hours,
        [],
        'America/New_York',
        new Date('2026-11-23T15:00:00Z'),
      ),
    ).toMatchObject({
      isOpen: true,
      localNow: '2026-11-23T10:00:00-05:00',
      closesAt: '2026-11-23T17:00:00-05:00',
    });
    expect(
      computeOpeningStatus(
        hours,
        [],
        'Asia/Kolkata',
        new Date('2026-11-23T02:00:00Z'),
      ),
    ).toMatchObject({
      isOpen: false,
      localNow: '2026-11-23T07:30:00+05:30',
      nextOpenAt: '2026-11-23T09:00:00+05:30',
    });
  });

  it('uses the offset at the next opening across a DST change', () => {
    // New York kembali ke EST pada 1 Nov 2026; Sabtu 31 Okt masih EDT.
    const status = computeOpeningStatus(
      { mon: [{ open: '09:00', close: '17:00' }] },
      [],
      'America/New_York',
      new Date('2026-10-31T16:00:00Z'),
    );

    expect(status).toMatchObject({
      localNow: '2026-10-31T12:00:00-04:00',
      nextOpenAt: '2026-11-02T09:00:00-05:00',
    });
  });
});

describe('upcomingClosures', () => {
  it('keeps only closures from today within the window', () => {
    const closures = [
      { date: '2026-11-22', note: 'kemarin' },
      { date: '2026-11-23', note: 'hari ini' },
      { date: '2026-12-22', note: 'hari ke-29' },
      { date: '2026-12-23', note: 'hari ke-30' },
    ];

    expect(
      upcomingClosures(closures, JAKARTA, at('2026-11-23T08:00:00'), 30).map(
        (closure) => closure.note,
      ),
    ).toEqual(['hari ini', 'hari ke-29']);
  });
});
