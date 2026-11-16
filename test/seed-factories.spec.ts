import { describe, expect, it } from 'vitest';
import { createSeedDataset } from '../src/database/factories/seed-factories.js';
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
    expect(createSeedDataset(context, 'test-seed').menu[0].id).not.toBe(
      createSeedDataset(context, 'other-seed').menu[0].id,
    );
  });

  it('keeps generated relationships valid', () => {
    const dataset = createSeedDataset(context);
    const menuIds = new Set(dataset.menu.map((item) => item.id));
    const ingredientIds = new Set(dataset.ingredients.map((item) => item.id));
    expect(
      dataset.recipes.every((recipe) => menuIds.has(recipe.menuItemId)),
    ).toBe(true);
    expect(
      dataset.recipes
        .flatMap((recipe) => recipe.components)
        .every((component) => ingredientIds.has(component.ingredientId)),
    ).toBe(true);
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
