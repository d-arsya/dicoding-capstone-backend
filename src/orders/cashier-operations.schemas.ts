import { z } from 'zod';
import { orderItemsSchema } from './order.schemas.js';

const money = z.number().int().min(0).safe();

export const openShiftSchema = z.object({ openingCash: money });
export const closeShiftSchema = z.object({ countedCash: money });
export const shiftIdParamsSchema = z.object({ id: z.uuid() });
export const additionalOrderSchema = z.object({
  paymentMethod: z.enum(['cash', 'qris']),
  items: orderItemsSchema,
});
export const voidOrderSchema = z.object({
  reason: z.string().trim().min(1).max(200),
});
export const actionPinSchema = z
  .string()
  .regex(/^\d{4}$/, 'X-Action-Pin must contain exactly 4 digits');

export type OpenShiftInput = z.infer<typeof openShiftSchema>;
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;
export type AdditionalOrderInput = z.infer<typeof additionalOrderSchema>;
export type VoidOrderInput = z.infer<typeof voidOrderSchema>;
