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
