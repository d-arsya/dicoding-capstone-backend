import {
  WEEKDAYS,
  sessionMinutes,
  timeToMinutes,
  type Closure,
  type WeeklyHours,
} from './restaurant.schemas.js';

const MINUTES_PER_DAY = 24 * 60;
/** Batas pencarian jadwal buka berikutnya (kontrak-chatbot.md 3.4). */
const NEXT_OPEN_SEARCH_DAYS = 14;

export interface OpeningStatus {
  configured: boolean;
  isOpen: boolean | null;
  /** Waktu lokal tenant saat status dihitung, ISO dengan offset. */
  localNow: string;
  closesAt: string | null;
  nextOpenAt: string | null;
  reason: 'closure' | 'outside_hours' | null;
  closureNote: string | null;
}

interface LocalNow {
  date: string;
  minutes: number;
}

/**
 * Status buka saat `now` menurut jam buka mingguan dan hari libur tenant.
 * Hari libur menutup sesi yang dimulai pada tanggal itu; sisa sesi hari
 * sebelumnya yang lewat tengah malam tetap berjalan.
 */
export function computeOpeningStatus(
  weeklyHours: WeeklyHours,
  closures: Closure[],
  timezone: string,
  now: Date,
): OpeningStatus {
  const local = localNow(now, timezone);
  const localNowIso = toIso(local.date, local.minutes, timezone);
  const configured = WEEKDAYS.some((day) => weeklyHours[day] !== undefined);
  if (!configured) {
    return {
      configured,
      isOpen: null,
      localNow: localNowIso,
      closesAt: null,
      nextOpenAt: null,
      reason: null,
      closureNote: null,
    };
  }

  const closed = new Map(closures.map((closure) => [closure.date, closure]));
  // Menit relatif terhadap tengah malam lokal hari ini; mulai dari kemarin
  // untuk menangkap sesi yang lewat tengah malam.
  const intervals: Array<{ start: number; end: number }> = [];
  for (let offset = -1; offset <= NEXT_OPEN_SEARCH_DAYS; offset += 1) {
    const date = addDays(local.date, offset);
    if (closed.has(date)) continue;
    for (const session of weeklyHours[weekdayOf(date)] ?? []) {
      const start = offset * MINUTES_PER_DAY + timeToMinutes(session.open);
      intervals.push({ start, end: start + sessionMinutes(session) });
    }
  }
  intervals.sort((left, right) => left.start - right.start);

  const current = intervals.find(
    (interval) =>
      interval.start <= local.minutes && local.minutes < interval.end,
  );
  if (current) {
    // Sesi yang bersambung (mis. Sabtu 16:00-00:00 lalu Minggu 00:00-02:00) dianggap satu.
    let end = current.end;
    for (const interval of intervals) {
      if (interval.start === end) end = interval.end;
    }
    return {
      configured,
      isOpen: true,
      localNow: localNowIso,
      closesAt: relativeIso(local.date, end, timezone),
      nextOpenAt: null,
      reason: null,
      closureNote: null,
    };
  }

  const next = intervals.find((interval) => interval.start > local.minutes);
  const closure = closed.get(local.date);
  return {
    configured,
    isOpen: false,
    localNow: localNowIso,
    closesAt: null,
    nextOpenAt: next ? relativeIso(local.date, next.start, timezone) : null,
    reason: closure ? 'closure' : 'outside_hours',
    closureNote: closure?.note || null,
  };
}

/** Hari libur mulai hari ini sampai `days` hari ke depan menurut tanggal lokal tenant. */
export function upcomingClosures(
  closures: Closure[],
  timezone: string,
  now: Date,
  days: number,
): Closure[] {
  const today = localNow(now, timezone).date;
  const until = addDays(today, days);
  return closures.filter(
    (closure) => closure.date >= today && closure.date < until,
  );
}

/** Tanggal lokal hari ini di zona waktu tenant, format YYYY-MM-DD. */
export function localToday(now: Date, timezone: string): string {
  return localNow(now, timezone).date;
}

function localNow(now: Date, timezone: string): LocalNow {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function weekdayOf(date: string) {
  // getUTCDay: 0 = Minggu; WEEKDAYS dimulai dari Senin.
  return WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;
}

function relativeIso(today: string, minutes: number, timezone: string) {
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  return toIso(
    addDays(today, days),
    minutes - days * MINUTES_PER_DAY,
    timezone,
  );
}

/** Waktu lokal (tanggal + menit) sebagai ISO dengan offset zona waktu pada saat itu. */
function toIso(date: string, minutes: number, timezone: string): string {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  const wallClockUtc = Date.parse(`${date}T${hh}:${mm}:00Z`);
  // Tebak instan dengan offset jam dinding, lalu baca ulang offset di instan itu (DST).
  const guess =
    wallClockUtc - offsetMinutes(new Date(wallClockUtc), timezone) * 60_000;
  const offset = offsetMinutes(new Date(guess), timezone);
  const sign = offset < 0 ? '-' : '+';
  const absolute = Math.abs(offset);
  const offsetText = `${sign}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
  return `${date}T${hh}:${mm}:00${offsetText}`;
}

function offsetMinutes(instant: Date, timezone: string): number {
  const name =
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'longOffset',
    })
      .formatToParts(instant)
      .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT';
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (!match) return 0;
  const value = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === '-' ? -value : value;
}
