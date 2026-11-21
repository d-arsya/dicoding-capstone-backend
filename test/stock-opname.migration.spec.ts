import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  stockOpnameMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('stock opname migration', () => {
  it('creates tenant-scoped opname tables and adjustment sources', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      stockOpnameMigrations,
    );
    try {
      await dataSource.runMigrations();
      const tables = (await dataSource.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('stock_opnames', 'stock_opname_lines') ORDER BY table_name`,
      )) as Array<{ table_name: string }>;
      expect(tables.map((row) => row.table_name)).toEqual([
        'stock_opname_lines',
        'stock_opnames',
      ]);
      const sourceColumns = (await dataSource.query(
        `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'stock_batches' AND column_name IN ('purchase_item_id', 'stock_opname_line_id') ORDER BY column_name`,
      )) as Array<{ column_name: string; is_nullable: string }>;
      expect(sourceColumns).toEqual([
        { column_name: 'purchase_item_id', is_nullable: 'YES' },
        { column_name: 'stock_opname_line_id', is_nullable: 'YES' },
      ]);
      const activeIndex = (await dataSource.query(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'UQ_stock_opnames_tenant_active'`,
      )) as Array<{ indexname: string }>;
      expect(activeIndex).toHaveLength(1);
      const scopeConstraint = (await dataSource.query(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = 'CK_idempotency_records_scope_type'`,
      )) as Array<{ definition: string }>;
      expect(scopeConstraint[0]?.definition).toContain('stock_opname');
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
