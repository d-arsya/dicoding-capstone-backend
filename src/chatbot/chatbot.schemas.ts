import { z } from 'zod';

export const chatSessionCreateSchema = z
  .object({
    previousToken: z.string().trim().min(1).max(2048).optional(),
  })
  .default({});

export const chatSessionClaimsSchema = z.object({
  sub: z.uuid(),
  tid: z.uuid(),
  tbl: z.uuid(),
  qtv: z.string().regex(/^[0-9a-f]{16}$/),
  iat: z.number().int(),
  exp: z.number().int(),
});

export type ChatSessionCreateInput = z.infer<typeof chatSessionCreateSchema>;

export const chatMessageInputSchema = z.object({
  message: z.string().trim().min(1).max(500),
  cart: z
    .array(
      z.object({
        id: z.string(),
        menuItemId: z.string(),
        optionChoiceIds: z.array(z.string()),
        note: z.string(),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .max(30)
    .default([]),
  quickReplyId: z.string().max(20).optional(),
  clientMessageId: z.string().uuid(),
});

export type ChatMessageInput = z.infer<typeof chatMessageInputSchema>;
