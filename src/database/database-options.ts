import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseQueryLogger } from './database-query.logger.js';

const directory = dirname(fileURLToPath(import.meta.url));

export function createDatabaseOptions(url: string) {
  return {
    type: 'postgres' as const,
    url,
    // Sumber .ts dikompilasi ke dist; Node dan TypeORM memuat hasil .js.
    entities: [join(directory, '../**/*.entity.js')],
    migrations: [join(directory, 'migrations/*.js')],
    synchronize: false,
    migrationsRun: false,
    logging: true,
    logger: new DatabaseQueryLogger(),
    maxQueryExecutionTime: 500,
  };
}
