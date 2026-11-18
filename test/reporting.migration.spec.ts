import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  reportingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('reporting migration', () => {
  it('creates and removes the tenant reporting indexes', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      reportingMigrations,
    );
    try {
      await dataSource.runMigrations();
      const names = [
        'IX_orders_tenant_paid_at',
        'IX_cashier_shifts_tenant_closed_at',
        'IX_purchases_tenant_received_date',
        'IX_stock_opnames_tenant_posted_at',
      ];
      const rows = (await dataSource.query(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[]) ORDER BY indexname`,
        [names],
      )) as Array<{ indexname: string }>;
      expect(rows.map((row) => row.indexname)).toEqual([...names].sort());
      await dataSource.undoLastMigration();
      const afterDown = (await dataSource.query(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
        [names],
      )) as Array<{ indexname: string }>;
      expect(afterDown).toEqual([]);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
