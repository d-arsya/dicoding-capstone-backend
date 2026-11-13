import type { DataSource } from 'typeorm';

export const LEGACY_TENANT_ID = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
export const LEGACY_TAX_RATE_ID = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db002';

export function assertFreshDatabaseTarget(input: {
  nodeEnv: string;
  databaseUrl: string;
}): { hostname: string; databaseName: string } {
  const url = new URL(input.databaseUrl);
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  return { hostname: url.hostname, databaseName };
}

export async function removeLegacyBootstrapData(
  dataSource: DataSource,
): Promise<void> {
  await dataSource.transaction(async (manager) => {
    await manager.query('DELETE FROM "tax_rates" WHERE "id" = $1', [
      LEGACY_TAX_RATE_ID,
    ]);
    await manager.query('DELETE FROM "tenants" WHERE "id" = $1', [
      LEGACY_TENANT_ID,
    ]);
  });

  const rows = (await dataSource.query(
    'SELECT COUNT(*)::int AS "count" FROM "tenants"',
  )) as Array<{ count: number | string }>;
  const tenantCount = Number(rows[0]?.count ?? 0);
  if (tenantCount !== 0) {
    throw new Error(
      `Fresh migration menghasilkan ${tenantCount} tenant tak terduga; database tidak dianggap fresh`,
    );
  }
}
