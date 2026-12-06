import { z } from 'zod';

const safeInteger = z.number().int().nonnegative().refine(Number.isSafeInteger);
const positiveSafeInteger = z
  .number()
  .int()
  .positive()
  .refine(Number.isSafeInteger);
const uuidV4 = z.uuid();

export const ingredientIdParamsSchema = z.object({ id: uuidV4 });

export const ingredientListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(160).optional(),
  baseUnit: z.enum(['gram', 'milliliter', 'piece']).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  stockStatus: z.enum(['out_of_stock', 'low_stock', 'in_stock']).optional(),
});

export const ingredientCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  baseUnit: z.enum(['gram', 'milliliter', 'piece']),
  requiresExpiry: z.boolean().default(false),
  lowStockThreshold: safeInteger.default(0),
});

export const ingredientUpdateSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  requiresExpiry: z.boolean().optional(),
  lowStockThreshold: safeInteger.optional(),
  isActive: z.boolean().optional(),
});

const purchaseItemSchema = z.object({
  ingredientId: uuidV4,
  quantity: positiveSafeInteger,
  totalCost: safeInteger,
  expiresOn: z.string().date().optional(),
});

export const purchaseIdParamsSchema = z.object({ id: uuidV4 });

export const purchaseListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['draft', 'received', 'cancelled']).optional(),
  purchasedFrom: z.string().date().optional(),
  purchasedTo: z.string().date().optional(),
});

export const purchaseCreateSchema = z.object({
  purchasedOn: z.string().date(),
  supplierName: z.string().trim().max(160).nullable().optional(),
  referenceNumber: z.string().trim().max(120).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  items: z.array(purchaseItemSchema).min(1).max(100),
});

export const purchaseUpdateSchema = purchaseCreateSchema.partial().extend({
  items: z.array(purchaseItemSchema).min(1).max(100).optional(),
});

export const purchaseReceiveSchema = z.object({
  receivedAt: z.string().datetime({ offset: true }),
});

export const stockBatchListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  ingredientId: uuidV4.optional(),
  status: z.enum(['available', 'expired', 'depleted']).optional(),
  expiringWithinDays: z.coerce.number().int().min(0).max(365).optional(),
});

export const stockLedgerListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  ingredientId: uuidV4.optional(),
  batchId: uuidV4.optional(),
  movementType: z.string().trim().max(48).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

export const menuRecipeParamsSchema = z.object({ id: uuidV4 });

const recipeComponentSchema = z.object({
  ingredientId: uuidV4,
  quantity: positiveSafeInteger,
});

const recipeAdjustmentComponentSchema = z.object({
  ingredientId: uuidV4,
  quantityDelta: z
    .number()
    .int()
    .refine(Number.isSafeInteger)
    .refine((value) => value !== 0),
});

export const menuRecipeSchema = z.object({
  expectedRevision: z.number().int().min(0).max(2_147_483_647),
  components: z.array(recipeComponentSchema).max(100),
  optionAdjustments: z
    .array(
      z.object({
        optionChoiceId: uuidV4,
        components: z.array(recipeAdjustmentComponentSchema).max(100),
      }),
    )
    .max(200),
});

export type IngredientListInput = z.infer<typeof ingredientListSchema>;
export type IngredientCreateInput = z.infer<typeof ingredientCreateSchema>;
export type IngredientUpdateInput = z.infer<typeof ingredientUpdateSchema>;
export type PurchaseListInput = z.infer<typeof purchaseListSchema>;
export type PurchaseCreateInput = z.infer<typeof purchaseCreateSchema>;
export type PurchaseUpdateInput = z.infer<typeof purchaseUpdateSchema>;
export type PurchaseReceiveInput = z.infer<typeof purchaseReceiveSchema>;
export type StockBatchListInput = z.infer<typeof stockBatchListSchema>;
export type StockLedgerListInput = z.infer<typeof stockLedgerListSchema>;
export type MenuRecipeInput = z.infer<typeof menuRecipeSchema>;

export const inventoryForecastQuerySchema = z.object({
  horizonDays: z.coerce.number().int().min(1).max(7).default(7),
});

export type InventoryForecastQueryInput = z.infer<
  typeof inventoryForecastQuerySchema
>;
