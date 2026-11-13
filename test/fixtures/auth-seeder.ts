import type { DataSource } from 'typeorm';

const passwordHash =
  '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy';
const pinHash = '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau';

export async function seedAuthUsers(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    `
      INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash)
      VALUES
        ($1, $6, 'owner@banyubening.com', 'Banyu Bening Owner', 'owner', 'active', $4, $5),
        ($2, $6, 'admin@banyubening.com', 'Banyu Bening Admin', 'admin', 'active', $4, $5),
        ($3, $6, 'cashier@banyubening.com', 'Banyu Bening Cashier', 'cashier', 'active', $4, $5)
      ON CONFLICT (email) DO NOTHING
    `,
    [
      '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1001',
      '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1002',
      '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1003',
      passwordHash,
      pinHash,
      '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001',
    ],
  );
}
