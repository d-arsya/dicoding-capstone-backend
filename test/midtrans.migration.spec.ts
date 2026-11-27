import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  midtransMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('Midtrans migrations', () => {
  it('creates payment fee snapshots and payout storage', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      midtransMigrations,
    );
    try {
      await dataSource.runMigrations();
      const columns = (await dataSource.query(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_name = 'payments'
          AND column_name IN (
            'mdr_rate_bps', 'mdr_handling', 'charged_amount',
            'customer_fee_amount', 'provider_mdr_amount'
          )
        ORDER BY column_name
      `)) as Array<{ column_name: string }>;
      expect(columns.map((row) => row.column_name)).toEqual([
        'charged_amount',
        'customer_fee_amount',
        'mdr_handling',
        'mdr_rate_bps',
        'provider_mdr_amount',
      ]);

      const constraints = (await dataSource.query(`
        SELECT conname
        FROM pg_constraint
        WHERE conname = 'CK_payments_mdr_snapshots'
      `)) as Array<{ conname: string }>;
      expect(constraints).toHaveLength(1);

      const payouts = (await dataSource.query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'tenant_payouts'
      `)) as Array<{ table_name: string }>;
      expect(payouts).toHaveLength(1);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
