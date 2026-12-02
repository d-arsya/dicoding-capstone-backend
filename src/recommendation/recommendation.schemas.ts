import { z } from 'zod';

/** Peran kategori untuk aturan pasangan (rencana-rekomendasi.md 3.2). */
export const RECOMMENDATION_ROLES = [
  'utama',
  'minuman',
  'pendamping',
  'sambal',
  'penutup',
  'paket',
  'lainnya',
] as const;
export type RecommendationRole = (typeof RECOMMENDATION_ROLES)[number];

/** Peran bawaan kategori yang belum diatur pemilik. */
export const DEFAULT_ROLE: RecommendationRole = 'utama';
export const MAX_COMPANIONS = 5;

export const recommendationIdParamsSchema = z.object({ id: z.uuid() });

export const categoryRoleSchema = z.object({
  role: z.enum(RECOMMENDATION_ROLES),
});
export type CategoryRoleInput = z.infer<typeof categoryRoleSchema>;

export const menuRecommendationSchema = z.object({
  featured: z.boolean(),
  companionIds: z
    .array(z.uuid())
    .max(MAX_COMPANIONS)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Pendamping tidak boleh sama',
    }),
});
export type MenuRecommendationInput = z.infer<typeof menuRecommendationSchema>;

export const RECOMMENDATION_SURFACES = [
  'keranjang',
  'menu',
  'chat',
  'chat_tambahan',
  'kasir',
] as const;
export type RecommendationSurface = (typeof RECOMMENDATION_SURFACES)[number];

/** Isi keranjang sebagai daftar id menu dipisah koma (unik, maks 50). */
const cartQuery = z
  .string()
  .trim()
  .max(50 * 37)
  .optional()
  .transform((value) =>
    value ? [...new Set(value.split(',').filter(Boolean))] : [],
  )
  .pipe(z.array(z.uuid()).max(50));

export const publicRecommendationQuerySchema = z.object({
  surface: z.enum(['keranjang', 'menu']),
  cart: cartQuery,
  anchor: z.uuid().optional(),
  // Id acak per tab untuk kelompok pembanding; bukan identitas pelanggan.
  session: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});
export type PublicRecommendationQuery = z.infer<
  typeof publicRecommendationQuerySchema
>;

export const chatbotRecommendationQuerySchema = z.object({
  surface: z.enum(['chat', 'chat_tambahan']),
  cart: cartQuery,
});
export type ChatbotRecommendationQuery = z.infer<
  typeof chatbotRecommendationQuerySchema
>;

export const cashierRecommendationQuerySchema = z.object({
  cart: cartQuery,
});
export type CashierRecommendationQuery = z.infer<
  typeof cashierRecommendationQuerySchema
>;

export const recommendationEventsSchema = z.object({
  events: z
    .array(
      z.object({
        requestId: z.uuid(),
        menuItemId: z.uuid(),
        type: z.enum(['tampil', 'klik', 'tambah']),
      }),
    )
    .min(1)
    .max(50),
});
export type RecommendationEventsInput = z.infer<
  typeof recommendationEventsSchema
>;
