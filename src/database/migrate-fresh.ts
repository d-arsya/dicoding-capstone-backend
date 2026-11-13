import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { envSchema } from '../config/env.schema.js';
import { createDatabaseOptions } from './database-options.js';
import {
  assertFreshDatabaseTarget,
  removeLegacyBootstrapData,
} from './database-reset.js';

const env = envSchema.parse(process.env);
const target = assertFreshDatabaseTarget({
  nodeEnv: env.NODE_ENV,
  databaseUrl: env.DATABASE_URL,
});
const dataSource = new DataSource(createDatabaseOptions(env.DATABASE_URL));

console.warn(
  `[migrate:fresh] Menghapus seluruh schema ${target.hostname}/${target.databaseName}`,
);

await dataSource.initialize();
try {
  await dataSource.dropDatabase();
  const migrations = await dataSource.runMigrations();
  await removeLegacyBootstrapData(dataSource);
  console.info(
    `[migrate:fresh] Selesai: ${migrations.length} migration, 0 tenant. Buat tenant pertama melalui Platform Admin.`,
  );
} finally {
  await dataSource.destroy();
}
