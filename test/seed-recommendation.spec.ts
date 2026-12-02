import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createSeedDataset } from '../src/database/factories/seed-factories.js';

describe('seed recommendation draft', () => {
  it('maps the draft names to seeded categories and menus', () => {
    const dataset = createSeedDataset({
      tenantId: randomUUID(),
      ownerId: randomUUID(),
      adminId: randomUUID(),
      cashierId: randomUUID(),
    });
    const categoryIds = new Set(dataset.categories.map((row) => row.id));
    const menuIds = new Set(dataset.menu.map((row) => row.id));

    expect(dataset.recommendationCategoryRoles).toHaveLength(
      dataset.categories.length,
    );
    expect(
      dataset.recommendationCategoryRoles.every((row) =>
        categoryIds.has(row.categoryId),
      ),
    ).toBe(true);
    expect(dataset.recommendationFeatured).toHaveLength(6);
    expect(dataset.recommendationCompanions).toHaveLength(118);
    for (const row of dataset.recommendationCompanions) {
      expect(menuIds.has(row.menuItemId)).toBe(true);
      expect(menuIds.has(row.companionMenuItemId)).toBe(true);
      expect(row.menuItemId).not.toBe(row.companionMenuItemId);
      expect(row.position).toBeGreaterThanOrEqual(1);
      expect(row.position).toBeLessThanOrEqual(5);
    }
  });
});
