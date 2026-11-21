import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  masterDataMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('restaurant master data migration', () => {
  it('creates seeded singleton configuration and tax rate', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      masterDataMigrations,
    );
    try {
      await dataSource.runMigrations();
      const config = await dataSource.query(
        'SELECT name, city, timezone, qr_base_url FROM restaurant_config WHERE singleton_key = 1',
      );
      const tax = await dataSource.query(
        'SELECT rate_bps, effective_from, cancelled_at FROM tax_rates ORDER BY effective_from',
      );
      expect(config).toEqual([
        {
          name: 'Banyu Bening Resto',
          city: 'Salatiga',
          timezone: 'Asia/Jakarta',
          qr_base_url: 'https://banyubening.vercel.app/menu',
        },
      ]);
      expect(tax).toHaveLength(1);
      expect(Number(tax[0].rate_bps)).toBe(1100);
      expect(tax[0].cancelled_at).toBeNull();
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
