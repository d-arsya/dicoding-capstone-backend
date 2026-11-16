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
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    'At least one field is required',
  );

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

export type RestaurantConfigPatchInput = z.infer<
  typeof restaurantConfigPatchSchema
>;
export type TaxRateCreateInput = z.infer<typeof taxRateCreateSchema>;
export type QrisImageUploadInput = z.infer<typeof qrisImageUploadSchema>;
export type QrisImageConfirmInput = z.infer<typeof qrisImageConfirmSchema>;
