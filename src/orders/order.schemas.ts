import { z } from 'zod';

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{8,20}$/, 'customerPhone must be a valid phone number')
  .refine((value) => {
    try {
      normalizePhone(value);
      return true;
    } catch {
      return false;
    }
  }, 'customerPhone must be a valid E.164 phone number')
  .transform((value) => normalizePhone(value));

const orderItemSchema = z.object({
  menuItemId: z.uuid(),
  quantity: z.number().int().min(1).max(20),
  note: z.string().trim().max(200).optional(),
  optionChoiceIds: z.array(z.uuid()).max(50).default([]),
  // Daftar rekomendasi asal baris; tidak valid berarti diabaikan, bukan ditolak.
  recommendationRequestId: z.uuid().optional(),
});

export const orderItemsSchema = z
  .array(orderItemSchema)
  .min(1)
  .max(30)
  .superRefine((items, context) => {
    if (items.reduce((total, item) => total + item.quantity, 0) > 100) {
      context.addIssue({
        code: 'custom',
        message: 'Jumlah total tidak boleh melebihi 100',
      });
    }
  });

export const createOrderSchema = z.object({
  customerName: z.string().trim().min(1).max(120).optional(),
  customerPhone: phoneSchema,
  paymentMethod: z.enum(['cash', 'qris']),
  items: orderItemsSchema,
  // Token sesi chat untuk atribusi; tidak valid berarti diabaikan, bukan ditolak.
  chatSessionToken: z.string().max(2048).optional(),
  // Id acak per tab halaman menu, untuk membandingkan kelompok rekomendasi dan holdout.
  recommendationSession: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});

export const tableTokenParamsSchema = z.object({
  tableToken: z.string().trim().min(40).max(128),
});

export const publicOrderTokenParamsSchema = z.object({
  orderToken: z.string().trim().min(40).max(128),
});

export const orderIdParamsSchema = z.object({ id: z.uuid() });

export const orderListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum([
      'pending_payment',
      'paid',
      'processing',
      'ready',
      'delivered',
      'expired',
      'voided',
    ])
    .optional(),
  paymentStatus: z
    .enum([
      'pending_payment',
      'pending_proof',
      'pending_verification',
      'rejected',
      'paid',
      'expired',
      'voided',
    ])
    .optional(),
  paymentMethod: z.enum(['cash', 'qris']).optional(),
  tableId: z.uuid().optional(),
  queue: z.enum(['payment', 'fulfillment', 'active']).optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type OrderListInput = z.infer<typeof orderListSchema>;

function normalizePhone(value: string): string {
  const compact = value.replace(/[ ()-]/g, '');
  const normalized = compact.startsWith('00')
    ? `+${compact.slice(2)}`
    : compact.startsWith('+')
      ? compact
      : compact.startsWith('0')
        ? `+62${compact.slice(1)}`
        : compact.startsWith('62')
          ? `+${compact}`
          : `+${compact}`;
  if (!/^\+[1-9][0-9]{7,14}$/.test(normalized)) {
    throw new Error('customerPhone must be a valid E.164 phone number');
  }
  return normalized;
}
