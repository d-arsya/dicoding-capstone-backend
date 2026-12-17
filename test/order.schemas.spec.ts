import { describe, expect, it } from 'vitest';
import { createOrderSchema } from '../src/orders/order.schemas.js';
import { roundHalfUp } from '../src/orders/order-calculation.js';

const menuItemId = '11111111-1111-4111-8111-111111111111';

function input(overrides: Record<string, unknown> = {}) {
  return {
    customerPhone: '0812 3456-7890',
    paymentMethod: 'cash',
    items: [{ menuItemId, quantity: 1 }],
    ...overrides,
  };
}

describe('customer order schema', () => {
  it('rounds invoice tax using half-up integer arithmetic', () => {
    expect(roundHalfUp(100n, 50n)).toBe(1n);
    expect(roundHalfUp(99n, 50n)).toBe(0n);
    expect(roundHalfUp(101n, 50n)).toBe(1n);
  });

  it('normalizes local Indonesian numbers to E.164', () => {
    expect(createOrderSchema.parse(input()).customerPhone).toBe(
      '+6281234567890',
    );
    expect(
      createOrderSchema.parse(input({ customerPhone: '6281234567890' }))
        .customerPhone,
    ).toBe('+6281234567890');
  });

  it('accepts international E.164 numbers and rejects invalid prefixes', () => {
    expect(
      createOrderSchema.parse(input({ customerPhone: '+14155552671' }))
        .customerPhone,
    ).toBe('+14155552671');
    expect(() =>
      createOrderSchema.parse(input({ customerPhone: '+00012345678' })),
    ).toThrow();
  });

  it('accepts checkout without optional name using local 08 phone and rejects empty or short phones', () => {
    const parsed = createOrderSchema.parse({
      customerPhone: '081234567890',
      paymentMethod: 'cash',
      items: [{ menuItemId, quantity: 1 }],
    });
    expect(parsed.customerName).toBeUndefined();
    expect(parsed.customerPhone).toBe('+6281234567890');
    expect(() =>
      createOrderSchema.parse(input({ customerPhone: '' })),
    ).toThrow();
    expect(() =>
      createOrderSchema.parse(input({ customerPhone: '123' })),
    ).toThrow();
  });

  it('enforces item and quantity limits', () => {
    expect(() =>
      createOrderSchema.parse(
        input({
          items: Array.from({ length: 31 }, () => ({
            menuItemId,
            quantity: 1,
          })),
        }),
      ),
    ).toThrow();
    expect(() =>
      createOrderSchema.parse(
        input({
          items: [
            { menuItemId, quantity: 20 },
            { menuItemId, quantity: 20 },
            { menuItemId, quantity: 20 },
            { menuItemId, quantity: 20 },
            { menuItemId, quantity: 20 },
            { menuItemId, quantity: 1 },
          ],
        }),
      ),
    ).toThrow();
  });
});
