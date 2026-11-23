import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  restaurantInfoMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('restaurant info migration', () => {
  it('creates the per-tenant info table and removes it on down', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      restaurantInfoMigrations,
    );
    try {
      await dataSource.runMigrations();
      const columns = (await dataSource.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'restaurant_info' ORDER BY column_name`,
      )) as Array<{ column_name: string }>;
      expect(columns.map((column) => column.column_name)).toContain(
        'weekly_hours',
      );
      await expect(
        dataSource.query(
          `INSERT INTO "restaurant_info" ("tenant_id", "weekly_hours") VALUES (gen_random_uuid(), '[]'::jsonb)`,
        ),
      ).rejects.toThrow();

      await dataSource.undoLastMigration();
      const afterDown = (await dataSource.query(
        `SELECT to_regclass('public.restaurant_info') AS "table", to_regtype('restaurant_halal_status') AS "type"`,
      )) as Array<{ table: string | null; type: string | null }>;
      expect(afterDown[0]).toEqual({ table: null, type: null });
    } finally {
      await dataSource.destroy();
    }
  });
});
