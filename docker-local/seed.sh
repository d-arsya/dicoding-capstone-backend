#!/bin/sh
# Data demo Banyu Bening (seeder development backend), lalu aktifkan chatbot dan arahkan
# link QR ke frontend lokal. Halaman menu QR hanya dilayani host publik (www), bukan host tenant. Aman dijalankan ulang; session tenant ikut dihapus seeder.
set -e
cd "$(dirname "$0")"

docker compose --profile seed run --rm --build seed

docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d banyubening <<'SQL'
UPDATE tenants
SET chatbot_enabled = true,
    chatbot_knowledge = CASE WHEN chatbot_knowledge = ''
      THEN 'Jam buka: setiap hari 10.00-22.00 WIB. Parkir motor dan mobil tersedia. Pembayaran tunai atau QRIS di kasir.'
      ELSE chatbot_knowledge END,
    qr_base_url = 'http://www.tumbass.localhost:5173/menu'
WHERE slug IN ('banyu-bening', 'banyubening');
SQL

echo
echo 'Akun demo (password: password):'
docker compose exec -T db psql -U postgres -d banyubening -tAc \
  "SELECT '  ' || role || ': ' || email FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE t.slug IN ('banyu-bening', 'banyubening') ORDER BY role"
echo 'Halaman menu meja:'
docker compose exec -T db psql -U postgres -d banyubening -tAc \
  "SELECT '  http://www.tumbass.localhost:5173/menu/' || qr_token FROM restaurant_tables r JOIN tenants t ON t.id = r.tenant_id WHERE t.slug IN ('banyu-bening', 'banyubening') AND r.is_active ORDER BY r.sort_order, r.code LIMIT 3"
