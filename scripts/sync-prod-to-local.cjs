const { Client } = require('pg');

const PROD_URL = 'postgresql://roja:kar1m4Swaitau761@45.158.126.130:31432/banyubening';
const LOCAL_URL = 'postgresql://postgres:postgres@localhost:5432/banyubening';
const TENANT_ID = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

async function main() {
  console.log('Connecting to Production DB...');
  const prod = new Client({ connectionString: PROD_URL });
  await prod.connect();

  console.log('Connecting to Local DB...');
  const local = new Client({ connectionString: LOCAL_URL });
  await local.connect();

  try {
    console.log('\n--- Disabling local FK checks temporarily or truncating in reverse dependency order ---');
    const tablesToClean = [
      'auth_sessions',
      'audit_logs',
      'order_status_history',
      'payment_status_history',
      'payment_proof_attempts',
      'payments',
      'order_item_options',
      'order_item_ingredient_snapshots',
      'order_items',
      'orders',
      'invoice_counters',
      'menu_recipe_option_adjustments',
      'menu_option_choices',
      'menu_option_groups',
      'menu_recipe_components',
      'menu_recipes',
      'stock_consumptions',
      'inventory_shortages',
      'stock_opname_lines',
      'stock_opnames',
      'stock_ledger_entries',
      'stock_batches',
      'purchase_items',
      'purchases',
      'menu_items',
      'categories',
      'ingredients',
      'restaurant_tables',
      'tax_rates',
      'users',
      'tenants'
    ];

    for (const t of tablesToClean) {
      await local.query(`TRUNCATE TABLE "${t}" CASCADE;`);
    }
    console.log('✓ Cleaned local tables.');

    // Helper to copy table
    async function copyTable(tableName, transformRow = null) {
      const prodRes = await prod.query(`SELECT * FROM "${tableName}";`);
      if (prodRes.rows.length === 0) {
        console.log(`- ${tableName}: 0 rows (skipped)`);
        return;
      }

      const columns = Object.keys(prodRes.rows[0]);
      const BATCH_SIZE = 200;

      for (let i = 0; i < prodRes.rows.length; i += BATCH_SIZE) {
        const batch = prodRes.rows.slice(i, i + BATCH_SIZE);
        const params = [];
        const valueClauses = [];
        let p = 1;

        for (let row of batch) {
          if (transformRow) {
            row = transformRow(row);
          }
          const placeholders = [];
          for (const col of columns) {
            params.push(row[col]);
            placeholders.push(`$${p++}`);
          }
          valueClauses.push(`(${placeholders.join(', ')})`);
        }

        await local.query(`
          INSERT INTO "${tableName}" (${columns.map(c => `"${c}"`).join(', ')})
          VALUES ${valueClauses.join(',\n')}
        `, params);
      }

      console.log(`✓ ${tableName}: copied ${prodRes.rows.length} rows.`);
    }

    console.log('\n--- Copying Core Infrastructure ---');
    // 1. Tenants (transform hostname & qr_base_url for local development)
    await copyTable('tenants', (row) => {
      if (row.id === TENANT_ID) {
        return {
          ...row,
          hostname: 'banyubening.tumbass.localhost:5173',
          qr_base_url: 'http://www.tumbass.localhost:5173/menu'
        };
      }
      return row;
    });

    // 2. Users & Tax Rates
    await copyTable('users');
    await copyTable('tax_rates');

    // 3. Restaurant Tables
    await copyTable('restaurant_tables');

    console.log('\n--- Copying Master Catalog & Inventory ---');
    await copyTable('categories');
    await copyTable('ingredients');
    await copyTable('menu_items');
    await copyTable('menu_recipes');
    await copyTable('menu_recipe_components');
    await copyTable('menu_option_groups');
    await copyTable('menu_option_choices');
    await copyTable('menu_recipe_option_adjustments');

    console.log('\n--- Copying Inventory & Purchases ---');
    await copyTable('purchases');
    await copyTable('purchase_items');
    await copyTable('stock_batches');
    await copyTable('stock_ledger_entries');

    console.log('\n--- Copying Transactional Data (Orders & Payments) ---');
    await copyTable('orders');
    await copyTable('order_items');
    await copyTable('payments');
    await copyTable('invoice_counters');

    console.log('\n=== VERIFICATION ON LOCAL DB ===');
    const localTables = [
      'tenants', 'users', 'restaurant_tables', 'categories', 'ingredients',
      'menu_items', 'menu_recipes', 'menu_recipe_components',
      'menu_option_groups', 'menu_option_choices', 'menu_recipe_option_adjustments',
      'purchases', 'stock_batches', 'orders', 'order_items', 'payments'
    ];
    for (const t of localTables) {
      const res = await local.query(`SELECT count(*) FROM "${t}";`);
      console.log(`Local ${t}: ${res.rows[0].count}`);
    }

    const tenantRes = await local.query(`SELECT id, slug, hostname, qr_base_url FROM tenants WHERE id = $1`, [TENANT_ID]);
    console.log('\nLocal tenant config:');
    console.table(tenantRes.rows);

  } finally {
    await prod.end();
    await local.end();
    console.log('\nAll database connections closed.');
  }
}

main().catch(err => {
  console.error('Fatal sync error:', err);
  process.exit(1);
});
