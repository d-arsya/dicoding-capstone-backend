import { z } from 'zod';
import {
  ChatComplaintCategory,
  ChatComplaintStatus,
} from './entities/chat-complaint.entity.js';

/** Maksimal keluhan per pesan, sama dengan batas per sesi di layanan AI. */
export const MAX_COMPLAINTS_PER_MESSAGE = 3;

const PHONE = /(?<!\d)(\+?\d[\d\s-]{7,}\d)(?!\d)/g;

/** Ringkasan dari layanan AI sudah disamarkan; disamarkan ulang sebagai lapisan kedua. */
export function cleanSummary(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(PHONE, (match) => `${match.slice(0, 3)}****`)
    .slice(0, 140);
}

export const reportComplaintsSchema = z.object({
  clientMessageId: z.uuid(),
  complaints: z
    .array(
      z.object({
        category: z.nativeEnum(ChatComplaintCategory),
        summary: z
          .string()
          .max(300)
          .transform(cleanSummary)
          .pipe(z.string().min(1)),
      }),
    )
    .min(1)
    .max(MAX_COMPLAINTS_PER_MESSAGE),
});

export type ReportComplaintsInput = z.infer<typeof reportComplaintsSchema>;

export const complaintIdParamsSchema = z.object({ id: z.uuid() });

const dateOnly = z.iso.date();

export const listComplaintsSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    category: z.nativeEnum(ChatComplaintCategory).optional(),
    status: z.nativeEnum(ChatComplaintStatus).optional(),
  })
  .refine((input) => !input.from || !input.to || input.from <= input.to, {
    message: 'from harus sebelum atau sama dengan to',
    path: ['from'],
  });

export type ListComplaintsInput = z.infer<typeof listComplaintsSchema>;

export const complaintSummarySchema = z
  .object({ from: dateOnly.optional(), to: dateOnly.optional() })
  .refine((input) => !input.from || !input.to || input.from <= input.to, {
    message: 'from harus sebelum atau sama dengan to',
    path: ['from'],
  });

export type ComplaintSummaryInput = z.infer<typeof complaintSummarySchema>;
