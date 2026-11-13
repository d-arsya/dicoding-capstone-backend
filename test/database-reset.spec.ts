import { describe, expect, it } from 'vitest';
import { assertFreshDatabaseTarget } from '../src/database/database-reset.js';

describe('migrate:fresh safety', () => {
  it('accepts a named loopback development database', () => {
    expect(
      assertFreshDatabaseTarget({
        nodeEnv: 'development',
        databaseUrl: 'postgresql://user:secret@localhost:5432/banyu_test',
        allowRemote: false,
      }),
    ).toEqual({ hostname: 'localhost', databaseName: 'banyu_test' });
  });

  it('rejects production, system databases, and remote targets by default', () => {
    expect(() =>
      assertFreshDatabaseTarget({
        nodeEnv: 'production',
        databaseUrl: 'postgresql://user:secret@localhost:5432/banyu_prod',
        allowRemote: false,
      }),
    ).toThrow(/Reset production ditolak/);
    expect(() =>
      assertFreshDatabaseTarget({
        nodeEnv: 'development',
        databaseUrl: 'postgresql://user:secret@localhost:5432/postgres',
        allowRemote: false,
      }),
    ).toThrow(/tidak boleh direset/);
    expect(() =>
      assertFreshDatabaseTarget({
        nodeEnv: 'development',
        databaseUrl: 'postgresql://user:secret@db.example.test:5432/banyu_dev',
        allowRemote: false,
      }),
    ).toThrow(/non-loopback/);
  });

  it('accepts production only with the explicit flag and exact database name', () => {
    expect(
      assertFreshDatabaseTarget({
        nodeEnv: 'production',
        databaseUrl:
          'postgresql://user:secret@db.example.test:5432/banyu_production',
        allowRemote: false,
        allowProduction: true,
        confirmation: 'banyu_production',
      }),
    ).toEqual({
      hostname: 'db.example.test',
      databaseName: 'banyu_production',
    });

    expect(() =>
      assertFreshDatabaseTarget({
        nodeEnv: 'production',
        databaseUrl:
          'postgresql://user:secret@db.example.test:5432/banyu_production',
        allowRemote: false,
        allowProduction: true,
        confirmation: 'wrong_database',
      }),
    ).toThrow(/sama persis/);
  });
});
