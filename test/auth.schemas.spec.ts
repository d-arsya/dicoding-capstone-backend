import { describe, expect, it } from 'vitest';
import { staffUpdateSchema } from '../src/auth/auth.schemas.js';

describe('staff update schema', () => {
  it('normalizes an updated email and rejects an empty update', () => {
    expect(
      staffUpdateSchema.parse({
        email: 'ADMIN@EXAMPLE.TEST',
        displayName: ' Admin ',
      }),
    ).toEqual({
      email: 'admin@example.test',
      displayName: 'Admin',
    });
    expect(staffUpdateSchema.safeParse({}).success).toBe(false);
  });
});
