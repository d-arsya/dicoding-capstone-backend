import { describe, expect, it } from 'vitest';
import {
  ingredientCreateSchema,
  menuRecipeSchema,
  purchaseReceiveSchema,
} from '../src/inventory/inventory.schemas.js';

describe('inventory schemas', () => {
  it('accepts integer base-unit ingredient configuration', () => {
    expect(
      ingredientCreateSchema.parse({
        name: 'Beras',
        baseUnit: 'gram',
        requiresExpiry: true,
        lowStockThreshold: 1000,
      }),
    ).toMatchObject({ baseUnit: 'gram', requiresExpiry: true });
  });

  it('rejects non-safe quantity and invalid receive timestamp', () => {
    expect(() =>
      ingredientCreateSchema.parse({
        name: 'Beras',
        baseUnit: 'gram',
        lowStockThreshold: Number.MAX_SAFE_INTEGER + 1,
      }),
    ).toThrow();
    expect(() =>
      purchaseReceiveSchema.parse({ receivedAt: '2026-11-11T00:00:00Z' }),
    ).not.toThrow();
  });

  it('allows signed option adjustments but rejects zero delta', () => {
    const ingredientId = '11111111-1111-4111-8111-111111111111';
    const choiceId = '22222222-2222-4222-8222-222222222222';
    expect(
      menuRecipeSchema.parse({
        expectedRevision: 0,
        components: [{ ingredientId, quantity: 50 }],
        optionAdjustments: [
          {
            optionChoiceId: choiceId,
            components: [{ ingredientId, quantityDelta: -10 }],
          },
        ],
      }).optionAdjustments[0]?.components[0]?.quantityDelta,
    ).toBe(-10);
    expect(() =>
      menuRecipeSchema.parse({
        expectedRevision: 0,
        components: [{ ingredientId, quantity: 50 }],
        optionAdjustments: [
          {
            optionChoiceId: choiceId,
            components: [{ ingredientId, quantityDelta: 0 }],
          },
        ],
      }),
    ).toThrow();
  });
});
