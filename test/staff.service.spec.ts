import { describe, expect, it } from 'vitest';
import { StaffService } from '../src/staff/staff.service.js';
import { UserRole, UserStatus } from '../src/auth/auth.types.js';

const input = {
  email: 'staff@banyubening.com',
  displayName: 'Staff',
  role: UserRole.CASHIER,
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
          email: 'owner@banyubening.com',
          displayName: 'Owner',
          role: UserRole.OWNER,
          status: UserStatus.ACTIVE,
          sessionId: 'session',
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
          email: 'admin@banyubening.com',
          displayName: 'Admin',
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
          sessionId: 'session',
        },
        { ...input, role: UserRole.ADMIN },
        null,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'STAFF_SCOPE_FORBIDDEN' }),
    });
  });
});
