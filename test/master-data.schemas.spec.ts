import { describe, expect, it } from 'vitest';
import {
  categoryCreateSchema,
  imageUploadSchema,
  menuOptionGroupCreateSchema,
  menuOptionChoiceCreateSchema,
} from '../src/catalog/catalog.schemas.js';
import {
  restaurantConfigPatchSchema,
  taxRateCreateSchema,
} from '../src/restaurant/restaurant.schemas.js';
import { tableCreateSchema } from '../src/tables/tables.schemas.js';

describe('master data schemas', () => {
  it('normalizes table codes and QR base URLs', () => {
    expect(
      tableCreateSchema.parse({ code: ' vip-01 ', name: 'VIP 01' }).code,
    ).toBe('VIP-01');
    expect(
      restaurantConfigPatchSchema.parse({
        qrBaseUrl: 'https://example.test/menu/',
      }).qrBaseUrl,
    ).toBe('https://example.test/menu');
  });

  it('rejects invalid timezone, tax and image size', () => {
    expect(() =>
      restaurantConfigPatchSchema.parse({ timezone: 'not/a-zone' }),
    ).toThrow();
    expect(() => taxRateCreateSchema.parse({ rateBps: 10001 })).toThrow();
    expect(() =>
      imageUploadSchema.parse({ contentLength: 2 * 1024 * 1024 + 1 }),
    ).toThrow();
  });

  it('requires enough range for an active option group', () => {
    expect(() =>
      menuOptionGroupCreateSchema.parse({
        name: 'Level',
        minSelections: 2,
        maxSelections: 1,
      }),
    ).toThrow();
    expect(
      menuOptionChoiceCreateSchema.parse({ name: 'Pedas', priceDelta: 0 })
        .priceDelta,
    ).toBe(0);
  });

  it('keeps category input bounded', () => {
    expect(() => categoryCreateSchema.parse({ name: '' })).toThrow();
    expect(categoryCreateSchema.parse({ name: 'Minuman' }).isActive).toBe(true);
  });
});
