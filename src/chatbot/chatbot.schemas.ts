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
