import { describe, expect, it } from 'vitest';
import {
  actionPinSchema,
  additionalOrderSchema,
  closeShiftSchema,
  openShiftSchema,
  voidOrderSchema,
} from '../src/orders/cashier-operations.schemas.js';

const menuItemId = '11111111-1111-4111-8111-111111111111';

describe('cashier operations schemas', () => {
  it('accepts safe non-negative cash counts only', () => {
    expect(openShiftSchema.parse({ openingCash: 0 })).toEqual({
      openingCash: 0,
    });
    expect(closeShiftSchema.parse({ countedCash: 125_000 })).toEqual({
      countedCash: 125_000,
    });
    expect(() => openShiftSchema.parse({ openingCash: -1 })).toThrow();
    expect(() =>
      closeShiftSchema.parse({ countedCash: Number.MAX_SAFE_INTEGER + 1 }),
    ).toThrow();
  });

  it('requires a four-digit action PIN and a trimmed void reason', () => {
    expect(actionPinSchema.parse('0123')).toBe('0123');
    expect(voidOrderSchema.parse({ reason: '  Salah meja  ' })).toEqual({
      reason: 'Salah meja',
    });
    expect(() => actionPinSchema.parse('123')).toThrow();
    expect(() => voidOrderSchema.parse({ reason: ' '.repeat(4) })).toThrow();
  });

  it('accepts only payment and item data for an additional order', () => {
    expect(
      additionalOrderSchema.parse({
        paymentMethod: 'qris',
        items: [{ menuItemId, quantity: 1 }],
        customerPhone: '+6281234567890',
      }),
    ).toEqual({
      paymentMethod: 'qris',
      items: [{ menuItemId, quantity: 1, optionChoiceIds: [] }],
    });
    expect(() =>
      additionalOrderSchema.parse({
        paymentMethod: 'cash',
        items: [],
      }),
    ).toThrow();
  });
});
