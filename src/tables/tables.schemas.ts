import { z } from 'zod';

const sortOrder = z.number().int().min(0).max(1_000_000);
const optionalBooleanQuery = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

export const tableCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .transform((value) => value.toUpperCase()),
  name: z.string().trim().min(1).max(120),
  sortOrder: sortOrder.default(0),
  isActive: z.boolean().default(true),
});

export const tableUpdateSchema = tableCreateSchema.partial();

export const tableListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  isActive: optionalBooleanQuery.optional(),
});

export const tableIdParamsSchema = z.object({ id: z.uuid() });
export const tableTokenParamsSchema = z.object({
  token: z.string().trim().min(20).max(128),
});

export type TableCreateInput = z.infer<typeof tableCreateSchema>;
export type TableUpdateInput = z.infer<typeof tableUpdateSchema>;
export type TableListInput = z.infer<typeof tableListSchema>;
