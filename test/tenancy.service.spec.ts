import { describe, expect, it, vi } from 'vitest';
import { TenantStatus } from '../src/restaurant/entities/restaurant-config.entity.js';
import { TenancyService } from '../src/tenancy/tenancy.service.js';

describe('TenancyService local hostname', () => {
  it('resolves a development tenant whose stored hostname still contains a port', async () => {
    const tenant = {
      id: 'tenant-1',
      name: 'Banyu Bening Resto',
      slug: 'banyu-bening',
      hostname: 'banyubening.tumbass.localhost:5173',
      status: TenantStatus.ACTIVE,
    };
    const queryBuilder = {
      where: vi.fn().mockReturnThis(),
      orWhere: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue(tenant),
    };
    const tenants = {
      createQueryBuilder: vi.fn(() => queryBuilder),
      findOne: vi.fn(),
    };
    const values = {
      PUBLIC_HOSTNAMES: ['www.tumbass.localhost'],
      PLATFORM_HOSTNAMES: ['admin.tumbass.localhost'],
      LOCAL_DEV_TENANT_HOSTNAME: 'banyubening.tumbass.localhost:5173',
      NODE_ENV: 'development',
    } as const;
    const config = {
      get: vi.fn((key: keyof typeof values) => values[key]),
    };
    const service = new TenancyService(tenants as never, config as never);

    await expect(
      service.resolveHostname('BANYUBENING.TUMBASS.LOCALHOST:5173'),
    ).resolves.toMatchObject({
      surface: 'tenant',
      hostname: 'banyubening.tumbass.localhost',
      tenant,
    });
    expect(queryBuilder.getOne).toHaveBeenCalledOnce();
  });
});
