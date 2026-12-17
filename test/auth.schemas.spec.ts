import { describe, expect, it } from 'vitest';
import { loginSchema, staffUpdateSchema } from '../src/auth/auth.schemas.js';

describe('login schema', () => {
  it('lowercases uppercase emails and rejects un-trimmed whitespace at the API boundary', () => {
    expect(
      loginSchema.parse({
        email: 'ADMIN@EXAMPLE.TEST',
        password: 'password123',
      }),
    ).toEqual({
      email: 'admin@example.test',
      password: 'password123',
    });
    expect(
      loginSchema.safeParse({
        email: '  ADMIN@EXAMPLE.TEST  ',
        password: 'password123',
      }).success,
    ).toBe(false);
  });
});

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
