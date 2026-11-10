import { describe, expect, it } from 'vitest';
import {
  loginSchema,
  resetPinSchema,
  staffCreateSchema,
} from '../src/auth/auth.schemas.js';

describe('auth schemas', () => {
  it('normalizes login email', () => {
    expect(
      loginSchema.parse({
        email: 'OWNER@BANYUBENING.COM',
        password: 'password',
      }),
    ).toEqual({ email: 'owner@banyubening.com', password: 'password' });
  });

  it('requires exactly four PIN digits', () => {
    expect(() => resetPinSchema.parse({ pin: '123' })).toThrow();
    expect(() => resetPinSchema.parse({ pin: '12345' })).toThrow();
    expect(resetPinSchema.parse({ pin: '1234' })).toEqual({ pin: '1234' });
  });

  it('limits staff creation to admin and cashier roles', () => {
    const result = staffCreateSchema.parse({
      email: 'cashier@banyubening.com',
      displayName: 'Cashier',
      role: 'cashier',
      password: 'password',
      pin: '1234',
    });
    expect(result.role).toBe('cashier');
    expect(() => ({
      ...result,
      role: 'owner',
    })).not.toThrow();
    expect(() =>
      staffCreateSchema.parse({ ...result, role: 'owner' }),
    ).toThrow();
  });
});
