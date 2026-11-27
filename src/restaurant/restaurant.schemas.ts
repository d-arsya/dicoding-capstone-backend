import { z } from 'zod';

const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
      return true;
    } catch {
      return false;
    }
  }, 'timezone must be a valid IANA timezone');

const qrBaseUrlSchema = z
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) && !url.hash && !url.search
    );
  }, 'qrBaseUrl must be an http(s) URL without query or hash')
  .transform((value) => value.replace(/\/$/, ''));

const orderExpiryMinutesSchema = z.number().int().min(5).max(120);

export const restaurantConfigPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    city: z.string().trim().min(1).max(120).optional(),
    timezone: timezoneSchema.optional(),
    qrBaseUrl: qrBaseUrlSchema.optional(),
    orderExpiryMinutes: orderExpiryMinutesSchema.optional(),
    chatbotEnabled: z.boolean().optional(),
    chatbotKnowledge: z.string().trim().max(4000).optional(),
    qrisMode: z.enum(['manual_proof', 'midtrans']).optional(),
    midtransCredentialMode: z.enum(['platform', 'custom']).optional(),
    midtransServerKey: z.string().trim().max(255).nullable().optional(),
    midtransClientKey: z.string().trim().max(255).nullable().optional(),
    midtransIsProduction: z.boolean().optional(),
    qrisMdrHandling: z.enum(['absorb', 'pass_to_customer']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Isi minimal satu kolom');

export const taxRateCreateSchema = z.object({
  rateBps: z.number().int().min(0).max(10_000),
  effectiveFrom: z.iso.datetime({ offset: true }).optional(),
});

export const taxRateIdParamsSchema = z.object({ id: z.uuid() });

export const qrisImageUploadSchema = z.object({
  contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  contentLength: z
    .number()
    .int()
    .min(1)
    .max(5 * 1024 * 1024),
});

export const qrisImageConfirmSchema = z.object({
  storageKey: z.string().trim().min(1).max(500),
});

export const WEEKDAYS = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const RESTAURANT_FACILITIES = [
  'parking',
  'prayer_room',
  'smoking_area',
  'air_conditioning',
  'power_outlets',
  'toilet',
  'kids_area',
  'wheelchair_access',
] as const;

export const HALAL_STATUSES = ['yes', 'no', 'unknown'] as const;

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

export function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours! * 60 + minutes!;
}

/** Durasi sesi dalam menit; `close` lebih kecil dari `open` berarti lewat tengah malam. */
export function sessionMinutes(session: OpeningSession): number {
  const open = timeToMinutes(session.open);
  const close = timeToMinutes(session.close);
  return close > open ? close - open : close + MINUTES_PER_DAY - open;
}

const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam HH:MM (00:00-23:59)');

const openingSessionSchema = z
  .strictObject({ open: timeSchema, close: timeSchema })
  .refine((session) => session.open !== session.close, {
    message: 'Jam tutup tidak boleh sama dengan jam buka',
    path: ['close'],
  });
export type OpeningSession = z.infer<typeof openingSessionSchema>;

const openingDaySchema = z
  .array(openingSessionSchema)
  .max(3, 'Maksimal 3 sesi per hari')
  .transform((sessions) =>
    [...sessions].sort(
      (left, right) => timeToMinutes(left.open) - timeToMinutes(right.open),
    ),
  )
  .optional();

/** Kunci hari yang tidak ada berarti belum diisi; array kosong berarti tutup. */
export const weeklyHoursSchema = z
  .strictObject({
    mon: openingDaySchema,
    tue: openingDaySchema,
    wed: openingDaySchema,
    thu: openingDaySchema,
    fri: openingDaySchema,
    sat: openingDaySchema,
    sun: openingDaySchema,
  })
  .superRefine((weeklyHours, context) => {
    // Semua sesi diletakkan di satu garis waktu mingguan agar sesi lewat tengah
    // malam juga diperiksa terhadap sesi pertama hari berikutnya (Minggu -> Senin).
    const intervals = WEEKDAYS.flatMap((day, dayIndex) =>
      (weeklyHours[day] ?? []).map((session, index) => {
        const start = dayIndex * MINUTES_PER_DAY + timeToMinutes(session.open);
        return { day, index, start, end: start + sessionMinutes(session) };
      }),
    ).sort((left, right) => left.start - right.start);
    if (intervals.length < 2) return;
    intervals.forEach((current, position) => {
      const wraps = position === intervals.length - 1;
      const next = intervals[wraps ? 0 : position + 1]!;
      const nextStart = wraps ? next.start + MINUTES_PER_WEEK : next.start;
      if (current.end > nextStart) {
        context.addIssue({
          code: 'custom',
          message: 'Sesi tumpang tindih dengan sesi lain',
          path: [next.day, next.index],
        });
      }
    });
  });
export type WeeklyHours = z.infer<typeof weeklyHoursSchema>;

const closureSchema = z.strictObject({
  date: z.iso.date(),
  note: z.string().trim().max(80).default(''),
});
export type Closure = z.infer<typeof closureSchema>;

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value ? value : null));

export const restaurantInfoPutSchema = z.strictObject({
  weeklyHours: weeklyHoursSchema,
  closures: z
    .array(closureSchema)
    .max(60, 'Maksimal 60 hari libur')
    .refine(
      (closures) =>
        new Set(closures.map((closure) => closure.date)).size ===
        closures.length,
      'Tanggal libur tidak boleh ganda',
    )
    .transform((closures) =>
      [...closures].sort((left, right) => left.date.localeCompare(right.date)),
    ),
  wifiSsid: nullableText(64),
  wifiPassword: nullableText(64),
  wifiPasswordHidden: z.boolean(),
  reservationAccepted: z.boolean().nullable(),
  reservationContact: nullableText(40),
  reservationNote: z.string().trim().max(300),
  halalStatus: z.enum(HALAL_STATUSES),
  takeawayAvailable: z.boolean().nullable(),
  outsideFoodAllowed: z.boolean().nullable(),
  policyNote: z.string().trim().max(300),
  facilities: z
    .array(z.enum(RESTAURANT_FACILITIES))
    .refine(
      (facilities) => new Set(facilities).size === facilities.length,
      'Fasilitas tidak boleh ganda',
    ),
  facilityNote: z.string().trim().max(200),
});

export type RestaurantInfoPutInput = z.infer<typeof restaurantInfoPutSchema>;
export type RestaurantConfigPatchInput = z.infer<
  typeof restaurantConfigPatchSchema
>;
export type TaxRateCreateInput = z.infer<typeof taxRateCreateSchema>;
export type QrisImageUploadInput = z.infer<typeof qrisImageUploadSchema>;
export type QrisImageConfirmInput = z.infer<typeof qrisImageConfirmSchema>;
