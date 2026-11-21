import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  inventoryMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('inventory and BOM migration', () => {
  it('creates inventory tables and constraints after v0.3.0 migrations', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      inventoryMigrations,
    );
    try {
      await dataSource.runMigrations();
      const tables = (await dataSource.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('ingredients', 'purchases', 'purchase_items', 'stock_batches', 'stock_ledger_entries', 'menu_recipes', 'menu_recipe_components', 'menu_recipe_option_adjustments', 'order_item_ingredient_snapshots') ORDER BY table_name`,
      )) as Array<{ table_name: string }>;
      expect(tables.map((row) => row.table_name)).toEqual([
        'ingredients',
        'menu_recipe_components',
        'menu_recipe_option_adjustments',
        'menu_recipes',
        'order_item_ingredient_snapshots',
        'purchase_items',
        'purchases',
        'stock_batches',
        'stock_ledger_entries',
      ]);
      const constraints = (await dataSource.query(
        `SELECT constraint_name FROM information_schema.table_constraints WHERE table_name = 'stock_batches' AND constraint_name = 'CK_stock_batches_remaining_quantity'`,
      )) as Array<{ constraint_name: string }>;
      expect(constraints).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
