import { describe, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { CreateAuthTables20261110120000 } from '../src/database/migrations/20261110120000-CreateAuthTables.js';
import { CreateRestaurantMasterData20261110150000 } from '../src/database/migrations/20261110150000-CreateRestaurantMasterData.js';
import { CreateCustomerOrdering20261111120000 } from '../src/database/migrations/20261111120000-CreateCustomerOrdering.js';
import { CreateInventoryAndBom20261111140000 } from '../src/database/migrations/20261111140000-CreateInventoryAndBom.js';
import { CreatePaymentAndPos20261112100000 } from '../src/database/migrations/20261112100000-CreatePaymentAndPos.js';
import { CreateSaasTenantFoundation20261113120000 } from '../src/database/migrations/20261113120000-CreateSaasTenantFoundation.js';
import { AddPlatformTenantManagementIndexes20261113150000 } from '../src/database/migrations/20261113150000-AddPlatformTenantManagementIndexes.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('SaaS tenant migration', () => {
  it('backfills tenant ownership and installs cross-tenant constraints', async () => {
    const baselineMigrations = [
      CreateAuthTables20261110120000,
      CreateRestaurantMasterData20261110150000,
      CreateCustomerOrdering20261111120000,
      CreateInventoryAndBom20261111140000,
      CreatePaymentAndPos20261112100000,
    ];
    const baseline = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      migrations: baselineMigrations,
      synchronize: false,
      migrationsRun: false,
    });
    await baseline.initialize();
    await baseline.runMigrations();
    await baseline.query(`
      INSERT INTO users (id, email, display_name, role, status, password_hash, pin_hash)
      VALUES (
        '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1001',
        'owner@legacy.example', 'Legacy Owner', 'owner', 'active',
        '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy',
        '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau'
      )
    `);
    await baseline.query(`
      INSERT INTO categories (id, name)
      VALUES ('3a7f9e0d-3e64-4b7e-8cb2-1c21a00d2001', 'Legacy Menu')
    `);
    await baseline.query(`
      INSERT INTO restaurant_tables (id, code, name, qr_token)
      VALUES (
        '4a7f9e0d-3e64-4b7e-8cb2-1c21a00d3001',
        'M01', 'Meja 01', 'legacy-table-token-with-sufficient-entropy'
      )
    `);
    await baseline.destroy();

    const dataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      migrations: [
        ...baselineMigrations,
        CreateSaasTenantFoundation20261113120000,
        AddPlatformTenantManagementIndexes20261113150000,
      ],
      synchronize: false,
      migrationsRun: false,
    });
    await dataSource.initialize();
    try {
      await dataSource.runMigrations();
      const tenant = (await dataSource.query(
        `SELECT slug, hostname, status FROM tenants WHERE id = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001'`,
      )) as Array<{ slug: string; hostname: string; status: string }>;
      expect(tenant).toEqual([
        {
          slug: 'banyubening',
          hostname: 'banyubening.tumbass.my.id',
          status: 'active',
        },
      ]);
      const nullableCounts = (await dataSource.query(`
        SELECT table_name, is_nullable
        FROM information_schema.columns
        WHERE column_name = 'tenant_id'
          AND table_schema = 'public'
          AND is_nullable <> 'NO'
      `)) as unknown[];
      expect(nullableCounts).toEqual([]);
      const constraints = (await dataSource.query(`
        SELECT conname
        FROM pg_constraint
        WHERE conname IN (
          'FK_order_items_order_id_tenant',
          'FK_payments_order_id_tenant',
          'FK_auth_sessions_user_id_tenant'
        )
      `)) as Array<{ conname: string }>;
      expect(constraints).toHaveLength(3);
      const backfilled = (await dataSource.query(`
        SELECT tenant_id FROM users
        UNION ALL SELECT tenant_id FROM categories
        UNION ALL SELECT tenant_id FROM restaurant_tables
      `)) as Array<{ tenant_id: string }>;
      expect(backfilled).toHaveLength(3);
      expect(new Set(backfilled.map((row) => row.tenant_id))).toEqual(
        new Set(['4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001']),
      );
      await dataSource.query(`
        INSERT INTO tenants (
          id, name, city, timezone, qr_base_url, order_expiry_minutes,
          qris_storage_key, qris_payload, created_at, updated_at,
          slug, hostname, status
        )
        SELECT
          '5d1f5d21-6d61-4b7c-9c3e-4f4a2a5db002', name, city, timezone,
          'https://www.tumbass.my.id/menu', order_expiry_minutes,
          NULL, NULL, now(), now(), 'tenant-dua',
          'tenant-dua.tumbass.my.id', 'active'
        FROM tenants
        WHERE id = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001'
      `);
      await expect(
        dataSource.query(`
          INSERT INTO auth_sessions (
            id, user_id, refresh_token_hash, expires_at, tenant_id
          ) VALUES (
            '6d1f5d21-6d61-4b7c-9c3e-4f4a2a5db003',
            '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1001',
            'cross-tenant-session-must-be-rejected', now() + interval '1 hour',
            '5d1f5d21-6d61-4b7c-9c3e-4f4a2a5db002'
          )
        `),
      ).rejects.toMatchObject({ driverError: { code: '23503' } });
      await expect(
        dataSource.query(`
          INSERT INTO users (
            id, email, display_name, role, status, password_hash, pin_hash,
            tenant_id, must_change_password
          ) VALUES (
            '7d1f5d21-6d61-4b7c-9c3e-4f4a2a5db004',
            'second-owner@legacy.example', 'Second Owner', 'owner', 'active',
            '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy',
            '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau',
            '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001', false
          )
        `),
      ).rejects.toMatchObject({ driverError: { code: '23505' } });
      const managementIndexes = (await dataSource.query(`
        SELECT indexname
        FROM pg_indexes
        WHERE indexname IN (
          'UQ_users_tenant_owner',
          'IX_platform_audit_logs_tenant_created'
        )
      `)) as Array<{ indexname: string }>;
      expect(managementIndexes).toHaveLength(2);
    } finally {
      await dataSource.destroy();
    }
  }, 30_000);
});
