import { describe, expect, it } from 'vitest';
import {
  stockOpnameCountSchema,
  stockOpnameCreateSchema,
  stockOpnameLineUpdateSchema,
} from '../src/inventory/stock-opname.schemas.js';

const ingredientId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('stock opname schemas', () => {
  it('requires the selected scope to contain unique ingredients', () => {
    expect(() =>
      stockOpnameCreateSchema.parse({ scope: 'selected' }),
    ).toThrow();
    expect(() =>
      stockOpnameCreateSchema.parse({
        scope: 'selected',
        ingredientIds: [ingredientId, ingredientId],
      }),
    ).toThrow();
    expect(
      stockOpnameCreateSchema.parse({
        scope: 'selected',
        ingredientIds: [ingredientId],
      }),
    ).toEqual({ scope: 'selected', ingredientIds: [ingredientId] });
  });

  it('accepts safe integer counts and manual gain metadata', () => {
    expect(
      stockOpnameCountSchema.parse({
        expectedRevision: 2,
        countedQuantity: 1_250,
      }),
    ).toEqual({ expectedRevision: 2, countedQuantity: 1_250 });
    expect(
      stockOpnameLineUpdateSchema.parse({
        expectedRevision: 3,
        gainTotalCost: 45_000,
        gainExpiresOn: '2026-12-01',
      }),
    ).toEqual({
      expectedRevision: 3,
      gainTotalCost: 45_000,
      gainExpiresOn: '2026-12-01',
    });
    expect(() =>
      stockOpnameCountSchema.parse({
        expectedRevision: 0,
        countedQuantity: -1,
      }),
    ).toThrow();
  });
});
