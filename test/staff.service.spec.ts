import { describe, expect, it, vi } from 'vitest';
import { UserEntity } from '../src/auth/entities/user.entity.js';
import { StaffService } from '../src/staff/staff.service.js';
import { UserRole, UserStatus } from '../src/auth/auth.types.js';

const input = {
  email: 'staff@banyubening.com',
  displayName: 'Staff',
  role: UserRole.CASHIER as const,
  password: 'password',
  pin: '1234',
};

describe('StaffService hierarchy', () => {
  it('prevents Owner from managing Cashier directly', async () => {
    const service = new StaffService({} as never, {} as never);
    await expect(
      service.create(
        {
          id: 'owner',
          tenantId: 'tenant-1',
          email: 'owner@banyubening.com',
          displayName: 'Owner',
          role: UserRole.OWNER,
          status: UserStatus.ACTIVE,
          sessionId: 'session',
          mustChangePassword: false,
        },
        input,
        null,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'STAFF_SCOPE_FORBIDDEN' }),
    });
  });

  it('prevents Admin from creating another Admin', async () => {
    const service = new StaffService({} as never, {} as never);
    await expect(
      service.create(
        {
          id: 'admin',
          tenantId: 'tenant-1',
          email: 'admin@banyubening.com',
          displayName: 'Admin',
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
          sessionId: 'session',
          mustChangePassword: false,
        },
        { ...input, role: UserRole.ADMIN },
        null,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'STAFF_SCOPE_FORBIDDEN' }),
    });
  });

  it('updates staff email, revokes sessions, and audits old and new values', async () => {
    const managed = Object.assign(new UserEntity(), {
      id: 'admin-user',
      tenantId: 'tenant-1',
      email: 'old@example.test',
      displayName: 'Admin Lama',
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
      createdAt: new Date('2026-11-01T00:00:00Z'),
      updatedAt: new Date('2026-11-01T00:00:00Z'),
    });
    const save = vi.fn(async (value) => value);
    const repository = {
      findOneBy: vi.fn().mockResolvedValue(managed),
      findOne: vi.fn().mockResolvedValue(managed),
      save,
    };
    const dataSource = {
      getRepository: vi.fn(() => repository),
      transaction: vi.fn(async (callback) =>
        callback({ getRepository: () => repository }),
      ),
    };
    const auth = {
      revokeAllSessions: vi.fn().mockResolvedValue(undefined),
      writeAudit: vi.fn().mockResolvedValue(undefined),
    };
    const service = new StaffService(dataSource as never, auth as never);

    const result = await service.update(
      {
        id: 'owner-user',
        tenantId: 'tenant-1',
        email: 'owner@example.test',
        displayName: 'Owner',
        role: UserRole.OWNER,
        status: UserStatus.ACTIVE,
        sessionId: 'session',
        mustChangePassword: false,
      },
      managed.id,
      { email: 'new@example.test', displayName: 'Admin Baru' },
      'request-1',
    );

    expect(result).toMatchObject({
      email: 'new@example.test',
      displayName: 'Admin Baru',
    });
    expect(auth.revokeAllSessions).toHaveBeenCalledWith(
      expect.anything(),
      'tenant-1',
      managed.id,
      'email_changed',
    );
    expect(auth.writeAudit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'staff.updated',
        metadata: {
          previous: {
            email: 'old@example.test',
            displayName: 'Admin Lama',
            status: UserStatus.ACTIVE,
          },
          current: {
            email: 'new@example.test',
            displayName: 'Admin Baru',
            status: UserStatus.ACTIVE,
          },
        },
      }),
    );
  });
});
