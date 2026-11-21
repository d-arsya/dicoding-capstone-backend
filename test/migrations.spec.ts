import { describe, expect, it } from 'vitest';
import { seedAuthUsers } from './fixtures/auth-seeder.js';
import {
  createMigrationTestDataSource,
  saasMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('auth migration and test seeder', () => {
  it('creates auth tables and deterministic users', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      saasMigrations,
    );
    try {
      await dataSource.runMigrations();
      await seedAuthUsers(dataSource);
      const result = (await dataSource.query(
        'SELECT role, email FROM users ORDER BY role',
      )) as Array<{ role: string; email: string }>;
      expect(result).toHaveLength(3);
      expect(result.map((row) => row.role).sort()).toEqual([
        'admin',
        'cashier',
        'owner',
      ]);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
