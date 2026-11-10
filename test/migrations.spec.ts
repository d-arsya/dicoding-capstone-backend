import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { createDatabaseOptions } from '../src/database/database-options.js';
import { seedAuthUsers } from './fixtures/auth-seeder.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('auth migration and test seeder', () => {
  it('creates auth tables and deterministic users', async () => {
    const dataSource = new DataSource(createDatabaseOptions(databaseUrl!));
    await dataSource.initialize();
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
