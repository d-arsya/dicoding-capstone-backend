import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { UserEntity } from '../src/auth/entities/user.entity.js';
import { PlatformAuditLogEntity } from '../src/platform/entities/platform-audit-log.entity.js';
import { PlatformService } from '../src/platform/platform.service.js';
import {
  platformTenantCreateSchema,
  platformTenantListSchema,
} from '../src/platform/platform.schemas.js';
import { RestaurantConfigEntity } from '../src/restaurant/entities/restaurant-config.entity.js';
import {
  createMigrationTestDataSource,
  recommendationTrackingMigrations,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('platform tenant lifecycle (Postgres)', () => {
  let db: DataSource;
  let platform: PlatformService;

  beforeAll(async () => {
    db = await createMigrationTestDataSource(
      databaseUrl!,
      recommendationTrackingMigrations,
      [UserEntity, RestaurantConfigEntity, PlatformAuditLogEntity],
    );
    await db.runMigrations();
    platform = new PlatformService(
      db,
      {
        createPasswordHash: async () => 'test-password-hash',
        createPinHash: async () => 'test-pin-hash',
      } as never,
      {
        normalizeHostname: (value: string) => value.trim().toLowerCase(),
      } as never,
      new ConfigService({
        PUBLIC_HOSTNAMES: ['tumbass.localhost'],
        PLATFORM_HOSTNAMES: ['admin.tumbass.localhost'],
      }) as never,
      {} as never,
    );
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
  });

  it('validates tenant and owner fields, creates a tenant, then finds only the matching record', async () => {
    expect(platformTenantCreateSchema.safeParse({}).success).toBe(false);
    const input = platformTenantCreateSchema.parse({
      name: 'Coverage Tenant',
      slug: 'coverage-tenant',
      hostname: 'coverage.tumbass.localhost',
      city: 'Bandung',
      qrBaseUrl: 'https://coverage.tumbass.localhost/menu',
      ownerEmail: 'owner@coverage.test',
      ownerDisplayName: 'Coverage Owner',
      ownerPassword: 'password123',
      ownerPin: '1234',
    });
    const created = await platform.createTenant(
      'platform@example.test',
      input,
      null,
    );
    expect(created).toMatchObject({
      name: 'Coverage Tenant',
      slug: 'coverage-tenant',
      hostname: 'coverage.tumbass.localhost',
      status: 'pending',
      owner: {
        email: 'owner@coverage.test',
        mustChangePassword: true,
      },
    });
    expect(JSON.stringify(created)).not.toContain('password123');
    const listed = await platform.listTenants(
      platformTenantListSchema.parse({ search: 'Coverage Tenant' }),
    );
    expect(listed.meta.total).toBe(1);
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]).toMatchObject({ id: created.id });
    expect(await platform.getTenant(created.id)).toMatchObject({
      owner: { email: 'owner@coverage.test' },
    });
    expect(
      await db.getRepository(PlatformAuditLogEntity).countBy({
        targetTenantId: created.id,
        action: 'tenant.created',
      }),
    ).toBe(1);
  }, 30_000);
});
