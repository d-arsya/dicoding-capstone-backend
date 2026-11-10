-- Banyu Bening Identity & Access bootstrap
--
-- This script is intentionally manual and must be run after the auth migration.
-- The committed demo credentials are known:
--   password: password
--   PIN:      1234
-- Do not reuse these credentials for a real customer-facing deployment.

BEGIN;

INSERT INTO users (
  id,
  email,
  display_name,
  role,
  status,
  password_hash,
  pin_hash
)
VALUES
  (
    '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1001',
    'owner@banyubening.com',
    'Banyu Bening Owner',
    'owner',
    'active',
    '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy',
    '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau'
  ),
  (
    '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1002',
    'admin@banyubening.com',
    'Banyu Bening Admin',
    'admin',
    'active',
    '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy',
    '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau'
  ),
  (
    '2a7f9e0d-3e64-4b7e-8cb2-1c21a00d1003',
    'cashier@banyubening.com',
    'Banyu Bening Cashier',
    'cashier',
    'active',
    '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy',
    '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau'
  )
ON CONFLICT (email) DO NOTHING;

COMMIT;
