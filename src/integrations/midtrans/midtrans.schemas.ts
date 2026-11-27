import { z } from 'zod';

export const midtransNotificationSchema = z.object({
  order_id: z.string().trim().uuid(),
  status_code: z.string().trim().min(1).max(3),
  gross_amount: z
    .string()
    .trim()
    .regex(/^\d+(?:\.\d+)?$/),
  signature_key: z.string().trim().min(1).max(1024),
  transaction_status: z.string().trim().min(1).max(50),
  transaction_id: z.string().trim().min(1).max(120),
  payment_type: z.string().trim().max(50).optional(),
  fraud_status: z.string().trim().max(50).optional(),
  settlement_time: z.string().trim().max(64).optional(),
  custom_field1: z.string().trim().max(500).optional(),
});

export type MidtransNotificationPayload = z.infer<
  typeof midtransNotificationSchema
>;
