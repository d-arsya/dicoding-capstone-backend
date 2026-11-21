import { z } from 'zod';

const safeMoney = z.number().int().min(0).safe();
const sortOrder = z.number().int().min(0).max(1_000_000);
const optionalBooleanQuery = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  sortOrder: sortOrder.default(0),
  isActive: z.boolean().default(true),
});

export const categoryUpdateSchema = categoryCreateSchema.partial();

export const categoryListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  isActive: optionalBooleanQuery.optional(),
});

export const categoryIdParamsSchema = z.object({ id: z.uuid() });

export const menuItemCreateSchema = z.object({
  categoryId: z.uuid(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  price: safeMoney,
  sortOrder: sortOrder.default(0),
  isActive: z.boolean().default(true),
  isAvailable: z.boolean().default(true),
});

export const menuItemUpdateSchema = menuItemCreateSchema.partial();

export const menuItemListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(160).optional(),
  categoryId: z.uuid().optional(),
  isActive: optionalBooleanQuery.optional(),
  isAvailable: optionalBooleanQuery.optional(),
});

export const menuItemIdParamsSchema = z.object({ id: z.uuid() });

const menuOptionGroupFields = z.object({
  name: z.string().trim().min(1).max(120),
  minSelections: z.number().int().min(0).max(50).default(0),
  maxSelections: z.number().int().min(1).max(50).default(1),
  sortOrder: sortOrder.default(0),
  isActive: z.boolean().default(false),
});

export const menuOptionGroupCreateSchema = menuOptionGroupFields.refine(
  (value) => value.minSelections <= value.maxSelections,
  {
    message: 'Jumlah pilihan minimum tidak boleh melebihi maksimum',
    path: ['minSelections'],
  },
);

export const menuOptionGroupUpdateSchema = menuOptionGroupFields
  .partial()
  .superRefine((value, context) => {
    if (
      value.minSelections !== undefined &&
      value.maxSelections !== undefined &&
      value.minSelections > value.maxSelections
    ) {
      context.addIssue({
        code: 'custom',
        path: ['minSelections'],
        message: 'Jumlah pilihan minimum tidak boleh melebihi maksimum',
      });
    }
  });

export const menuOptionChoiceCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  priceDelta: safeMoney.default(0),
  sortOrder: sortOrder.default(0),
  isActive: z.boolean().default(true),
});

export const menuOptionChoiceUpdateSchema =
  menuOptionChoiceCreateSchema.partial();

export const menuOptionGroupIdParamsSchema = z.object({ id: z.uuid() });
export const menuOptionChoiceIdParamsSchema = z.object({ id: z.uuid() });
export const menuItemOptionGroupParamsSchema = z.object({
  menuItemId: z.uuid(),
});
export const menuOptionChoiceGroupParamsSchema = z.object({
  groupId: z.uuid(),
});

export const imageUploadSchema = z.object({
  contentLength: z
    .number()
    .int()
    .min(1)
    .max(2 * 1024 * 1024),
});

export const imageConfirmSchema = z.object({
  storageKey: z.string().trim().min(1).max(500),
});

export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>;
export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>;
export type CategoryListInput = z.infer<typeof categoryListSchema>;
export type MenuItemCreateInput = z.infer<typeof menuItemCreateSchema>;
export type MenuItemUpdateInput = z.infer<typeof menuItemUpdateSchema>;
export type MenuItemListInput = z.infer<typeof menuItemListSchema>;
export type MenuOptionGroupCreateInput = z.infer<
  typeof menuOptionGroupCreateSchema
>;
export type MenuOptionGroupUpdateInput = z.infer<
  typeof menuOptionGroupUpdateSchema
>;
export type MenuOptionChoiceCreateInput = z.infer<
  typeof menuOptionChoiceCreateSchema
>;
export type MenuOptionChoiceUpdateInput = z.infer<
  typeof menuOptionChoiceUpdateSchema
>;
export type ImageUploadInput = z.infer<typeof imageUploadSchema>;
export type ImageConfirmInput = z.infer<typeof imageConfirmSchema>;
