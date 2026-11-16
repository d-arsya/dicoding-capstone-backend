import 'reflect-metadata';
import { DataSource, type EntityManager } from 'typeorm';
import { databaseEnvSchema } from '../config/env.schema.js';
import { createDatabaseOptions } from './database-options.js';
import { assertLocalSeedDatabase } from './seed-safety.js';
import {
  createDemoUsers,
  createSeedDataset,
} from './factories/seed-factories.js';

const env = databaseEnvSchema.parse(process.env);
assertLocalSeedDatabase(env.DATABASE_URL, process.env.NODE_ENV);

const dataSource = new DataSource(createDatabaseOptions(env.DATABASE_URL));
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const seed = process.env.SEED_VALUE ?? 'banyu-bening-dev';

async function insertRows(
  manager: EntityManager,
  table: string,
  columns: string[],
  rows: Array<Record<string, unknown>>,
): Promise<void> {
  for (const row of rows) {
    const values = columns.map((column) => {
      const property = column.replace(/_([a-z])/g, (_, letter: string) =>
        letter.toUpperCase(),
      );
      return row[property];
    });
    await manager.query(
      `INSERT INTO "${table}" (${columns.map((column) => `"${column}"`).join(', ')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
      values,
    );
  }
}

await dataSource.initialize();
try {
  await dataSource.transaction(async (manager) => {
    const tenantCandidates = (await manager.query(
      `SELECT id FROM tenants
       WHERE slug IN ('banyu-bening', 'banyubening')
          OR hostname IN ('banyubening.tumbass.localhost:5173', 'banyubening.tumbass.localhost', 'banyubening.tumbass.my.id')`,
    )) as Array<{ id: string }>;
    if (tenantCandidates.length > 1)
      throw new Error(
        'Seeder menemukan lebih dari satu tenant Banyu Bening; rapikan data development terlebih dahulu',
      );
    const tenant = tenantCandidates[0];
    if (!tenant) {
      await manager.query(
        `INSERT INTO tenants (id, name, slug, hostname, status, city, timezone, qr_base_url, order_expiry_minutes, qris_storage_key, qris_payload) VALUES ($1, 'Banyu Bening Resto', 'banyu-bening', 'banyubening.tumbass.localhost:5173', 'active', 'Salatiga', 'Asia/Jakarta', 'http://www.tumbass.localhost:5173/menu', 15, NULL, NULL)`,
        [tenantId],
      );
    }
    const actualTenantId = tenant?.id ?? tenantId;
    const usersBeforeSeed = (await manager.query(
      'SELECT email, role FROM users WHERE tenant_id = $1',
      [actualTenantId],
    )) as Array<{ email: string; role: string }>;
    const users = createDemoUsers(actualTenantId, seed);
    for (const user of users) {
      if (
        usersBeforeSeed.some(
          (existingUser) =>
            existingUser.email === user.email ||
            (user.role === 'owner' && existingUser.role === 'owner'),
        )
      )
        continue;
      await manager.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (email) DO NOTHING`,
        Object.values(user),
      );
    }
    const existing = (await manager.query(
      'SELECT id, role FROM users WHERE tenant_id = $1',
      [actualTenantId],
    )) as Array<{ id: string; role: string }>;
    const byRole = Object.fromEntries(
      existing.map((user) => [user.role, user.id]),
    );
    if (!byRole.owner || !byRole.admin || !byRole.cashier)
      throw new Error(
        'Seeder membutuhkan Owner, Admin, dan Cashier pada tenant banyubening',
      );
    const dataset = createSeedDataset(
      {
        tenantId: actualTenantId,
        ownerId: byRole.owner,
        adminId: byRole.admin,
        cashierId: byRole.cashier,
      },
      seed,
    );
    const tables = [
      'auth_sessions',
      'audit_logs',
      'stock_consumptions',
      'inventory_shortages',
      'payment_proof_attempts',
      'payment_status_history',
      'payments',
      'order_item_ingredient_snapshots',
      'order_item_options',
      'order_status_history',
      'idempotency_records',
      'order_items',
      'orders',
      'invoice_counters',
      'menu_recipe_option_adjustments',
      'menu_recipe_components',
      'menu_recipes',
      'stock_ledger_entries',
      'stock_batches',
      'purchase_items',
      'purchases',
      'ingredients',
      'menu_option_choices',
      'menu_option_groups',
      'menu_items',
      'categories',
      'restaurant_tables',
      'integration_outbox',
    ];
    for (const table of tables)
      await manager.query(`DELETE FROM "${table}" WHERE tenant_id = $1`, [
        actualTenantId,
      ]);
    await insertRows(
      manager,
      'categories',
      ['id', 'tenant_id', 'name', 'description', 'sort_order', 'is_active'],
      dataset.categories,
    );
    await insertRows(
      manager,
      'menu_items',
      [
        'id',
        'tenant_id',
        'category_id',
        'name',
        'description',
        'price',
        'sort_order',
        'is_active',
        'is_available',
      ],
      dataset.menu,
    );
    await insertRows(
      manager,
      'menu_option_groups',
      [
        'id',
        'tenant_id',
        'menu_item_id',
        'name',
        'min_selections',
        'max_selections',
        'sort_order',
        'is_active',
      ],
      dataset.optionGroups,
    );
    await insertRows(
      manager,
      'menu_option_choices',
      [
        'id',
        'tenant_id',
        'group_id',
        'name',
        'price_delta',
        'sort_order',
        'is_active',
      ],
      dataset.optionChoices,
    );
    await insertRows(
      manager,
      'restaurant_tables',
      [
        'id',
        'tenant_id',
        'code',
        'name',
        'qr_token',
        'sort_order',
        'is_active',
      ],
      dataset.tables,
    );
    await insertRows(
      manager,
      'ingredients',
      [
        'id',
        'tenant_id',
        'name',
        'base_unit',
        'requires_expiry',
        'low_stock_threshold',
        'is_active',
      ],
      dataset.ingredients,
    );
    await insertRows(
      manager,
      'purchases',
      [
        'id',
        'tenant_id',
        'status',
        'purchased_on',
        'supplier_name',
        'reference_number',
        'note',
        'created_by',
        'received_by',
        'received_at',
        'recorded_received_at',
        'cancelled_by',
        'cancelled_at',
        'receive_idempotency_key',
        'receive_request_hash',
      ],
      [dataset.purchase],
    );
    await insertRows(
      manager,
      'purchase_items',
      [
        'id',
        'tenant_id',
        'purchase_id',
        'ingredient_id',
        'ingredient_name_snapshot',
        'base_unit_snapshot',
        'quantity',
        'total_cost',
        'expires_on',
      ],
      dataset.purchaseItems,
    );
    await insertRows(
      manager,
      'stock_batches',
      [
        'id',
        'tenant_id',
        'ingredient_id',
        'purchase_item_id',
        'original_quantity',
        'remaining_quantity',
        'original_cost',
        'remaining_cost',
        'expires_on',
        'received_at',
      ],
      dataset.batches,
    );
    await insertRows(
      manager,
      'stock_ledger_entries',
      [
        'id',
        'tenant_id',
        'ingredient_id',
        'batch_id',
        'movement_type',
        'quantity_delta',
        'cost_delta',
        'source_type',
        'source_id',
        'actor_user_id',
        'request_id',
        'effective_at',
      ],
      dataset.ledger,
    );
    await insertRows(
      manager,
      'menu_recipes',
      ['menu_item_id', 'tenant_id', 'revision', 'updated_by'],
      dataset.recipes,
    );
    await insertRows(
      manager,
      'menu_recipe_components',
      ['id', 'tenant_id', 'menu_item_id', 'ingredient_id', 'quantity'],
      dataset.recipes.flatMap((recipe) => recipe.components),
    );
    await insertRows(
      manager,
      'orders',
      [
        'id',
        'tenant_id',
        'table_id',
        'table_code_snapshot',
        'table_name_snapshot',
        'public_token',
        'customer_name',
        'customer_phone',
        'status',
        'payment_method',
        'payment_status',
        'invoice_date',
        'invoice_number',
        'subtotal',
        'tax_rate_bps',
        'tax_amount',
        'grand_total',
        'actual_hpp',
        'hpp_complete',
        'paid_at',
        'paid_by',
        'expires_at',
      ],
      dataset.orders,
    );
    await insertRows(
      manager,
      'order_items',
      [
        'id',
        'tenant_id',
        'order_id',
        'menu_item_id',
        'menu_name_snapshot',
        'unit_price',
        'option_price_delta',
        'quantity',
        'line_total',
        'note',
        'sort_order',
        'inventory_tracked',
        'actual_hpp',
        'hpp_complete',
      ],
      dataset.orderItems,
    );
    await insertRows(
      manager,
      'payments',
      [
        'id',
        'tenant_id',
        'order_id',
        'method',
        'status',
        'amount',
        'verified_by',
        'verified_at',
        'external_verification_confirmed',
        'external_reference',
      ],
      dataset.payments,
    );
    await insertRows(
      manager,
      'order_status_history',
      [
        'id',
        'tenant_id',
        'order_id',
        'from_status',
        'to_status',
        'actor_kind',
        'actor_user_id',
        'reason',
        'request_id',
      ],
      dataset.orderHistory,
    );
    await insertRows(
      manager,
      'payment_status_history',
      [
        'id',
        'tenant_id',
        'payment_id',
        'from_status',
        'to_status',
        'actor_kind',
        'actor_user_id',
        'reason',
        'request_id',
      ],
      dataset.paymentHistory,
    );
    await insertRows(
      manager,
      'order_item_ingredient_snapshots',
      [
        'id',
        'tenant_id',
        'order_item_id',
        'ingredient_id',
        'ingredient_name_snapshot',
        'base_unit_snapshot',
        'recipe_revision',
        'quantity_per_unit',
        'total_quantity',
      ],
      dataset.snapshots,
    );
    await insertRows(
      manager,
      'stock_consumptions',
      [
        'id',
        'tenant_id',
        'order_id',
        'order_item_id',
        'ingredient_snapshot_id',
        'stock_batch_id',
        'quantity',
        'cost',
      ],
      dataset.consumptions,
    );
    console.info(
      `Seeded ${dataset.orders.length} orders, ${dataset.menu.length} menu items, and ${dataset.ingredients.length} ingredients for tenant ${actualTenantId}`,
    );
  });
} finally {
  await dataSource.destroy();
}
