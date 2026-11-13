import { describe, expect, it } from 'vitest';
import { assertFreshDatabaseTarget } from '../src/database/database-reset.js';

describe('migrate:fresh target', () => {
  it('resolves a development database target without a guard', () => {
    expect(
      assertFreshDatabaseTarget({
        nodeEnv: 'development',
        databaseUrl: 'postgresql://user:secret@localhost:5432/banyu_test',
      }),
    ).toEqual({ hostname: 'localhost', databaseName: 'banyu_test' });
  });

  it('resolves a remote production database target without a guard', () => {
    expect(
      assertFreshDatabaseTarget({
        nodeEnv: 'production',
        databaseUrl:
          'postgresql://user:secret@db.example.test:5432/banyu_production',
      }),
    ).toEqual({
      hostname: 'db.example.test',
      databaseName: 'banyu_production',
    });
  });
});
