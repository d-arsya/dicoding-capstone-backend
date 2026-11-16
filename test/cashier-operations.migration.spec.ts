import { describe, expect, it } from 'vitest';
import {
  cashierOperationsMigrations,
  createMigrationTestDataSource,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('cashier operations migration', () => {
  it('creates tenant-scoped shifts and expands order/payment states', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      cashierOperationsMigrations,
    );
    try {
      await dataSource.runMigrations();
      const tables = (await dataSource.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'cashier_shifts'`,
      )) as Array<{ table_name: string }>;
      expect(tables).toEqual([{ table_name: 'cashier_shifts' }]);
      const orderStatuses = (await dataSource.query(
        `SELECT enumlabel FROM pg_enum WHERE enumtypid = 'order_status'::regtype ORDER BY enumsortorder`,
      )) as Array<{ enumlabel: string }>;
      expect(orderStatuses.map((row) => row.enumlabel)).toContain('voided');
      const paymentColumns = (await dataSource.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'payments' AND column_name = 'shift_id'`,
      )) as Array<{ column_name: string }>;
      expect(paymentColumns).toEqual([{ column_name: 'shift_id' }]);
      const sourceDefault = (await dataSource.query(
        `SELECT column_default FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'source'`,
      )) as Array<{ column_default: string | null }>;
      expect(sourceDefault[0]?.column_default).toContain('customer');
      const idempotencyResource = (await dataSource.query(
        `SELECT is_nullable FROM information_schema.columns WHERE table_name = 'idempotency_records' AND column_name = 'resource_id'`,
      )) as Array<{ is_nullable: string }>;
      expect(idempotencyResource).toEqual([{ is_nullable: 'YES' }]);
      const openIndex = (await dataSource.query(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'UQ_cashier_shifts_tenant_open'`,
      )) as Array<{ indexname: string }>;
      expect(openIndex).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
