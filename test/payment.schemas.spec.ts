import { describe, expect, it } from 'vitest';
import {
  proofAcceptSchema,
  proofRejectSchema,
  proofUploadSchema,
} from '../src/orders/payment.schemas.js';

describe('payment schemas', () => {
  it('accepts only bounded proof uploads', () => {
    expect(
      proofUploadSchema.parse({
        contentType: 'image/png',
        contentLength: 1024,
      }),
    ).toEqual({ contentType: 'image/png', contentLength: 1024 });
    expect(() =>
      proofUploadSchema.parse({
        contentType: 'image/gif',
        contentLength: 1024,
      }),
    ).toThrow();
    expect(() =>
      proofUploadSchema.parse({
        contentType: 'image/png',
        contentLength: 5_242_881,
      }),
    ).toThrow();
  });

  it('requires external verification for QRIS accept', () => {
    expect(
      proofAcceptSchema.parse({ externalVerificationConfirmed: true }),
    ).toEqual({ externalVerificationConfirmed: true });
    expect(() =>
      proofAcceptSchema.parse({ externalVerificationConfirmed: false }),
    ).toThrow();
  });

  it('requires a note for the other rejection code', () => {
    expect(() => proofRejectSchema.parse({ rejectionCode: 'other' })).toThrow();
    expect(proofRejectSchema.parse({ rejectionCode: 'unreadable' })).toEqual({
      rejectionCode: 'unreadable',
    });
  });
});
