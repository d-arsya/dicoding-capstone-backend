import { z } from 'zod';

const uuid = z.uuid();
const revision = z.number().int().min(0).max(2_147_483_647);
const safeQuantity = z
  .number()
  .int()
  .nonnegative()
  .refine(Number.isSafeInteger);

export const stockOpnameIdParamsSchema = z.object({ id: uuid });
export const stockOpnameLineParamsSchema = z.object({
  id: uuid,
  ingredientId: uuid,
});

export const stockOpnameListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['counting', 'posted', 'cancelled']).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

export const stockOpnameCreateSchema = z
  .object({
    scope: z.enum(['full', 'selected']),
    ingredientIds: z.array(uuid).min(1).max(100).optional(),
  })
  .superRefine((value, context) => {
    if (value.scope === 'selected' && !value.ingredientIds)
      context.addIssue({
        code: 'custom',
        path: ['ingredientIds'],
        message: 'Pilih minimal satu bahan untuk cakupan terpilih',
      });
    if (value.scope === 'full' && value.ingredientIds)
      context.addIssue({
        code: 'custom',
        path: ['ingredientIds'],
        message: 'Cakupan penuh tidak boleh memilih bahan tertentu',
      });
    if (
      value.ingredientIds &&
      new Set(value.ingredientIds).size !== value.ingredientIds.length
    )
      context.addIssue({
        code: 'custom',
        path: ['ingredientIds'],
        message: 'Bahan yang dipilih tidak boleh duplikat',
      });
  });

export const stockOpnameCountSchema = z.object({
  expectedRevision: revision,
  countedQuantity: safeQuantity,
});

export const stockOpnameLineUpdateSchema = z.object({
  expectedRevision: revision,
  reason: z
    .enum(['damaged', 'shrinkage', 'spilled', 'expired'])
    .nullable()
    .optional(),
  note: z.string().trim().max(500).nullable().optional(),
  gainTotalCost: safeQuantity.positive().nullable().optional(),
  gainExpiresOn: z.string().date().nullable().optional(),
});

export const stockOpnameTransitionSchema = z.object({
  expectedRevision: revision,
});

export type StockOpnameListInput = z.infer<typeof stockOpnameListSchema>;
export type StockOpnameCreateInput = z.infer<typeof stockOpnameCreateSchema>;
export type StockOpnameCountInput = z.infer<typeof stockOpnameCountSchema>;
export type StockOpnameLineUpdateInput = z.infer<
  typeof stockOpnameLineUpdateSchema
>;
export type StockOpnameTransitionInput = z.infer<
  typeof stockOpnameTransitionSchema
>;
