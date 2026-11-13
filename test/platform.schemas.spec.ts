import { describe, expect, it } from 'vitest';
import {
  platformTenantListSchema,
  platformTenantOwnerResetCredentialsSchema,
  platformTenantOwnerUpdateSchema,
} from '../src/platform/platform.schemas.js';

describe('platform tenant schemas', () => {
  it('normalizes pagination and accepts supported filters', () => {
    expect(
      platformTenantListSchema.parse({
        page: '2',
        limit: '25',
        search: ' Banyu ',
        status: 'active',
        city: 'Banyuwangi',
        sort: 'name',
      }),
    ).toEqual({
      page: 2,
      limit: 25,
      search: 'Banyu',
      status: 'active',
      city: 'Banyuwangi',
      sort: 'name',
    });
  });

  it('rejects an empty Owner update and weak temporary credentials', () => {
    expect(platformTenantOwnerUpdateSchema.safeParse({}).success).toBe(false);
    expect(
      platformTenantOwnerResetCredentialsSchema.safeParse({
        password: 'short',
        pin: '12ab',
      }).success,
    ).toBe(false);
  });
});
