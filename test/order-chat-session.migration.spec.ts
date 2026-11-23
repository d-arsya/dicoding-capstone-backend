import { describe, expect, it } from 'vitest';
import {
  createMigrationTestDataSource,
  orderChatSessionMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('order chat session migration', () => {
  it('adds a nullable chat session column with a partial index', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      orderChatSessionMigrations,
    );
    try {
      await dataSource.runMigrations();
      const [column] = (await dataSource.query(
        `SELECT data_type, is_nullable FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'chat_session_id'`,
      )) as Array<{ data_type: string; is_nullable: string }>;
      expect(column).toEqual({ data_type: 'uuid', is_nullable: 'YES' });
      const indexes = (await dataSource.query(
        `SELECT indexname FROM pg_indexes WHERE indexname = 'IX_orders_tenant_chat_session'`,
      )) as unknown[];
      expect(indexes).toHaveLength(1);

      await dataSource.undoLastMigration();
      const afterDown = (await dataSource.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'chat_session_id'`,
      )) as unknown[];
      expect(afterDown).toEqual([]);
    } finally {
      await dataSource.destroy();
    }
  });
});
