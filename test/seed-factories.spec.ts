import { describe, expect, it } from 'vitest';
import { createSeedDataset } from '../src/database/factories/seed-factories.js';
import { tableTokenParamsSchema } from '../src/orders/order.schemas.js';
import { assertLocalSeedDatabase } from '../src/database/seed-safety.js';

const context = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  ownerId: '00000000-0000-4000-8000-000000000002',
  adminId: '00000000-0000-4000-8000-000000000003',
  cashierId: '00000000-0000-4000-8000-000000000004',
};

describe('seed factories', () => {
  it('generate the same related dataset for the same seed', () => {
    expect(createSeedDataset(context, 'test-seed')).toEqual(
      createSeedDataset(context, 'test-seed'),
    );
  });

  it('changes generated identifiers for a different seed', () => {
    expect(createSeedDataset(context, 'test-seed').menu[0]?.id).not.toBe(
      createSeedDataset(context, 'other-seed').menu[0]?.id,
    );
  });

  it('keeps generated relationships valid', () => {
    const dataset = createSeedDataset(context);
    const categoryIds = new Set(dataset.categories.map((c) => c.id));
    const menuIds = new Set(dataset.menu.map((item) => item.id));
    const optionGroupIds = new Set(
      dataset.optionGroups.map((group) => group.id),
    );

    expect(dataset.menu.every((item) => categoryIds.has(item.categoryId))).toBe(
      true,
    );
    expect(
      dataset.optionGroups.every((group) => menuIds.has(group.menuItemId)),
    ).toBe(true);
    expect(
      dataset.optionChoices.every((choice) =>
        optionGroupIds.has(choice.groupId),
      ),
    ).toBe(true);
  });

  it('creates table QR tokens that public ordering accepts', () => {
    const { tables } = createSeedDataset(context);

    for (const table of tables)
      expect(
        tableTokenParamsSchema.safeParse({ tableToken: table.qrToken }).success,
      ).toBe(true);
    expect(new Set(tables.map((table) => table.qrToken)).size).toBe(
      tables.length,
    );
  });
});

describe('seed safety', () => {
  it('allows only development databases on loopback', () => {
    expect(() =>
      assertLocalSeedDatabase(
        'postgresql://user:password@localhost:5432/app',
        'development',
      ),
    ).not.toThrow();
    expect(() =>
      assertLocalSeedDatabase(
        'postgresql://user:password@db.example.com:5432/app',
        'development',
      ),
    ).toThrow(/loopback/);
    expect(() =>
      assertLocalSeedDatabase(
        'postgresql://user:password@127.0.0.1:5432/app',
        'production',
      ),
    ).toThrow(/loopback/);
  });
});
