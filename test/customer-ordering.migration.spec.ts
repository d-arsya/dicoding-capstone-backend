import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  customerOrderingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('customer ordering migration', () => {
  it('creates order tables and default expiry configuration', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      customerOrderingMigrations,
    );
    try {
      await dataSource.runMigrations();
      const config = await dataSource.query(
        'SELECT order_expiry_minutes, qris_storage_key, qris_payload FROM restaurant_config WHERE singleton_key = 1',
      );
      const tables = await dataSource.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('orders', 'order_items', 'order_item_options', 'order_status_history', 'invoice_counters', 'idempotency_records') ORDER BY table_name`,
      );
      expect(config[0]).toEqual({
        order_expiry_minutes: 15,
        qris_storage_key: null,
        qris_payload: null,
      });
      expect(
        tables.map((row: { table_name: string }) => row.table_name),
      ).toEqual([
        'idempotency_records',
        'invoice_counters',
        'order_item_options',
        'order_items',
        'order_status_history',
        'orders',
      ]);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
