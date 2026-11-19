import { z } from 'zod';

export const proofUploadSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  contentLength: z.coerce
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024),
});

export const proofConfirmSchema = z.object({
  storageKey: z.string().trim().min(1).max(255),
});

export const proofAcceptSchema = z.object({
  externalVerificationConfirmed: z.literal(true),
  externalReference: z.string().trim().max(120).optional(),
});

export const proofRejectSchema = z
  .object({
    rejectionCode: z.enum([
      'unreadable',
      'amount_mismatch',
      'wrong_recipient',
      'duplicate',
      'other',
    ]),
    rejectionNote: z.string().trim().max(200).optional(),
  })
  .superRefine((value, context) => {
    if (value.rejectionCode === 'other' && !value.rejectionNote) {
      context.addIssue({
        code: 'custom',
        path: ['rejectionNote'],
        message: 'Catatan penolakan wajib diisi untuk alasan lainnya',
      });
    }
  });

export const orderTransitionSchema = z.object({
  status: z.enum(['processing', 'ready', 'delivered']),
});

export const paymentOrderIdSchema = z.object({ id: z.uuid() });
export const proofAttemptParamsSchema = z.object({
  id: z.uuid(),
  attemptId: z.uuid(),
});

export type ProofUploadInput = z.infer<typeof proofUploadSchema>;
export type ProofConfirmInput = z.infer<typeof proofConfirmSchema>;
export type ProofAcceptInput = z.infer<typeof proofAcceptSchema>;
export type ProofRejectInput = z.infer<typeof proofRejectSchema>;
export type OrderTransitionInput = z.infer<typeof orderTransitionSchema>;
