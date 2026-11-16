import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  paymentMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('payment and POS migration', () => {
  it('creates settlement, proof, consumption, shortage, and outbox tables', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      paymentMigrations,
    );
    try {
      await dataSource.runMigrations();
      const rows = (await dataSource.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('payments', 'payment_proof_attempts', 'payment_status_history', 'stock_consumptions', 'inventory_shortages', 'integration_outbox') ORDER BY table_name`,
      )) as Array<{ table_name: string }>;
      expect(rows.map((row) => row.table_name)).toEqual([
        'integration_outbox',
        'inventory_shortages',
        'payment_proof_attempts',
        'payment_status_history',
        'payments',
        'stock_consumptions',
      ]);
      const statusValues = (await dataSource.query(
        `SELECT enumlabel FROM pg_enum WHERE enumtypid = 'order_status'::regtype ORDER BY enumsortorder`,
      )) as Array<{ enumlabel: string }>;
      expect(statusValues.map((row) => row.enumlabel)).toEqual([
        'pending_payment',
        'paid',
        'processing',
        'ready',
        'delivered',
        'expired',
      ]);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
