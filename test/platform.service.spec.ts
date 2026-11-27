import { describe, expect, it, vi } from 'vitest';
import { UserEntity } from '../src/auth/entities/user.entity.js';
import { UserRole, UserStatus } from '../src/auth/auth.types.js';
import { PlatformAuditLogEntity } from '../src/platform/entities/platform-audit-log.entity.js';
import { PlatformService } from '../src/platform/platform.service.js';
import {
  RestaurantConfigEntity,
  TenantStatus,
} from '../src/restaurant/entities/restaurant-config.entity.js';

const tenantId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ownerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function tenant(status = TenantStatus.ACTIVE): RestaurantConfigEntity {
  return Object.assign(new RestaurantConfigEntity(), {
    id: tenantId,
    name: 'Banyu Bening',
    slug: 'banyubening',
    hostname: 'banyubening.tumbass.my.id',
    status,
    city: 'Banyuwangi',
    timezone: 'Asia/Jakarta',
    qrBaseUrl: 'https://www.tumbass.my.id/menu',
    orderExpiryMinutes: 15,
    qrisStorageKey: null,
    qrisPayload: null,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  });
}

function owner(): UserEntity {
  return Object.assign(new UserEntity(), {
    id: ownerId,
    tenantId,
    email: 'owner@example.test',
    displayName: 'Owner',
    role: UserRole.OWNER,
    status: UserStatus.ACTIVE,
    passwordHash: 'old-password-hash',
    pinHash: 'old-pin-hash',
    mustChangePassword: false,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  });
}

function harness(initialTenant = tenant()) {
  const initialOwner = owner();
  const tenantSave = vi.fn(async (value) => value);
  const ownerSave = vi.fn(async (value) => value);
  const auditSave = vi.fn(async (value) => value);
  const manager = {
    getRepository: (entity: unknown) => {
      if (entity === RestaurantConfigEntity) {
        return {
          findOne: vi.fn().mockResolvedValue(initialTenant),
          save: tenantSave,
        };
      }
      if (entity === UserEntity) {
        return {
          findOne: vi.fn().mockResolvedValue(initialOwner),
          save: ownerSave,
        };
      }
      if (entity === PlatformAuditLogEntity) return { save: auditSave };
      throw new Error('Unexpected repository');
    },
  };
  const auth = {
    createPasswordHash: vi.fn().mockResolvedValue('new-password-hash'),
    createPinHash: vi.fn().mockResolvedValue('new-pin-hash'),
    revokeAllSessions: vi.fn().mockResolvedValue(undefined),
    revokeTenantSessions: vi.fn().mockResolvedValue(undefined),
  };
  const service = new PlatformService(
    {
      transaction: (callback: (value: unknown) => unknown) => callback(manager),
    } as never,
    auth as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return {
    service,
    auth,
    initialOwner,
    tenantSave,
    ownerSave,
    auditSave,
  };
}

describe('PlatformService tenant lifecycle', () => {
  it('revokes every tenant session when deactivating', async () => {
    const { service, auth, auditSave } = harness();

    const result = await service.setStatus(
      'platform@example.test',
      tenantId,
      TenantStatus.INACTIVE,
      'request-1',
    );

    expect(auth.revokeTenantSessions).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      'tenant_deactivated',
    );
    expect(result.status).toBe(TenantStatus.INACTIVE);
    expect(auditSave).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'tenant.deactivated',
        targetTenantId: tenantId,
        metadata: { from: TenantStatus.ACTIVE, to: TenantStatus.INACTIVE },
      }),
    );
  });

  it('resets Owner credentials without putting secrets in platform audit', async () => {
    const { service, auth, initialOwner, ownerSave, auditSave } = harness();

    await service.resetTenantOwnerCredentials(
      'platform@example.test',
      tenantId,
      { password: 'temporary-secret', pin: '2468' },
      'request-2',
    );

    expect(initialOwner).toMatchObject({
      passwordHash: 'new-password-hash',
      pinHash: 'new-pin-hash',
      mustChangePassword: true,
    });
    expect(ownerSave).toHaveBeenCalledWith(initialOwner);
    expect(auth.revokeAllSessions).toHaveBeenCalledWith(
      expect.anything(),
      tenantId,
      ownerId,
      'platform_credentials_reset',
    );
    const auditPayload = auditSave.mock.calls[0]?.[0];
    expect(auditPayload).toMatchObject({
      action: 'tenant.owner_credentials_reset',
      metadata: { ownerUserId: ownerId },
    });
    expect(JSON.stringify(auditPayload)).not.toContain('temporary-secret');
    expect(JSON.stringify(auditPayload)).not.toContain('2468');
  });
});
