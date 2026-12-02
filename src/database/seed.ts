import 'reflect-metadata';
import { DataSource, type EntityManager } from 'typeorm';
import { databaseEnvSchema } from '../config/env.schema.js';
import { createDatabaseOptions } from './database-options.js';
import {
  createDemoUsers,
  createSeedDataset,
} from './factories/seed-factories.js';
// import { assertLocalSeedDatabase } from './seed-safety.js';

const env = databaseEnvSchema.parse(process.env);
// assertLocalSeedDatabase(env.DATABASE_URL, process.env.NODE_ENV);

const dataSource = new DataSource(createDatabaseOptions(env.DATABASE_URL));
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const seed = process.env.SEED_VALUE ?? 'banyu-bening-dev';

async function insertBatch<T extends Record<string, unknown>>(
  manager: EntityManager,
  table: string,
  columns: string[],
  rows: T[],
  chunkSize = 100,
): Promise<void> {
  if (rows.length === 0) return;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const valuePlaceholders: string[] = [];
    const values: unknown[] = [];
    let paramIndex = 1;

    for (const row of chunk) {
      const rowPlaceholders: string[] = [];
      for (const column of columns) {
        const property = column.replace(/_([a-z])/g, (_, letter: string) =>
          letter.toUpperCase(),
        );
        values.push((row as Record<string, unknown>)[property]);
        rowPlaceholders.push(`$${paramIndex++}`);
      }
      valuePlaceholders.push(`(${rowPlaceholders.join(', ')})`);
    }

    const sql = `INSERT INTO "${table}" (${columns.map((column) => `"${column}"`).join(', ')}) VALUES ${valuePlaceholders.join(', ')}`;
    await manager.query(sql, values);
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
    if (tenantCandidates.length > 1) {
      throw new Error(
        'Seeder menemukan lebih dari satu tenant Banyu Bening; rapikan data development terlebih dahulu',
      );
    }
    const tenant = tenantCandidates[0];
    if (!tenant) {
      await manager.query(
        `INSERT INTO tenants (id, name, slug, hostname, status, city, timezone, qr_base_url, order_expiry_minutes, qris_storage_key, qris_payload, chatbot_enabled, chatbot_knowledge) VALUES ($1, 'Banyu Bening Resto', 'banyu-bening', 'banyubening.tumbass.localhost:5173', 'active', 'Salatiga', 'Asia/Jakarta', 'http://www.tumbass.localhost:5173/menu', 15, NULL, NULL, true, '')`,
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
      ) {
        continue;
      }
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
    if (!byRole.owner || !byRole.admin || !byRole.cashier) {
      throw new Error(
        'Seeder membutuhkan Owner, Admin, dan Cashier pada tenant banyubening',
      );
    }
    const dataset = createSeedDataset(
      {
        tenantId: actualTenantId,
        ownerId: byRole.owner,
        adminId: byRole.admin,
        cashierId: byRole.cashier,
      },
      seed,
    );

    await manager.query(
      `UPDATE tenants
       SET chatbot_enabled = $2, chatbot_knowledge = $3
       WHERE id = $1`,
      [
        actualTenantId,
        dataset.tenant.chatbotEnabled,
        dataset.tenant.chatbotKnowledge,
      ],
    );
    const tables = [
      'auth_sessions',
      'audit_logs',
      'stock_consumptions',
      'inventory_shortages',
      'payment_proof_attempts',
      'payment_status_history',
      'payments',
      'cashier_shifts',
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
      'stock_opname_lines',
      'stock_opnames',
      'purchase_items',
      'purchases',
      'ingredients',
      'recommendation_companions',
      'recommendation_featured_items',
      'recommendation_category_roles',
      'menu_option_choices',
      'menu_option_groups',
      'menu_items',
      'categories',
      'restaurant_tables',
      'tax_rates',
      'restaurant_info',
      'integration_outbox',
    ];
    for (const table of tables) {
      await manager.query(`DELETE FROM "${table}" WHERE tenant_id = $1`, [
        actualTenantId,
      ]);
    }

    await insertBatch(
      manager,
      'restaurant_info',
      [
        'tenant_id',
        'weekly_hours',
        'closures',
        'wifi_ssid',
        'wifi_password',
        'wifi_password_hidden',
        'reservation_accepted',
        'reservation_contact',
        'reservation_note',
        'halal_status',
        'takeaway_available',
        'outside_food_allowed',
        'policy_note',
        'facilities',
        'facility_note',
        'updated_by',
      ],
      [dataset.restaurantInfo],
    );
    await insertBatch(
      manager,
      'tax_rates',
      [
        'id',
        'tenant_id',
        'rate_bps',
        'effective_from',
        'cancelled_at',
        'created_by',
        'cancelled_by',
        'created_at',
      ],
      dataset.taxRates,
    );

    await insertBatch(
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

    await insertBatch(
      manager,
      'categories',
      ['id', 'tenant_id', 'name', 'description', 'sort_order', 'is_active'],
      dataset.categories,
    );

    await insertBatch(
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

    await insertBatch(
      manager,
      'menu_items',
      [
        'id',
        'tenant_id',
        'category_id',
        'name',
        'description',
        'price',
        'image_storage_key',
        'sort_order',
        'is_active',
        'is_available',
      ],
      dataset.menu,
    );

    await insertBatch(
      manager,
      'recommendation_category_roles',
      ['tenant_id', 'category_id', 'role'],
      dataset.recommendationCategoryRoles,
    );
    await insertBatch(
      manager,
      'recommendation_featured_items',
      ['tenant_id', 'menu_item_id'],
      dataset.recommendationFeatured,
    );
    await insertBatch(
      manager,
      'recommendation_companions',
      ['tenant_id', 'menu_item_id', 'companion_menu_item_id', 'position'],
      dataset.recommendationCompanions,
    );

    await insertBatch(
      manager,
      'menu_recipes',
      ['menu_item_id', 'revision', 'updated_by', 'tenant_id'],
      dataset.recipes,
    );

    await insertBatch(
      manager,
      'menu_recipe_components',
      ['id', 'tenant_id', 'menu_item_id', 'ingredient_id', 'quantity'],
      dataset.recipeComponents,
    );

    await insertBatch(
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

    await insertBatch(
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

    await insertBatch(
      manager,
      'menu_recipe_option_adjustments',
      [
        'id',
        'tenant_id',
        'option_choice_id',
        'ingredient_id',
        'quantity_delta',
      ],
      dataset.recipeOptionAdjustments,
    );

    await insertBatch(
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
        'created_at',
        'updated_at',
      ],
      dataset.purchases,
    );

    await insertBatch(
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
        'created_at',
      ],
      dataset.purchaseItems,
    );

    await insertBatch(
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
        'created_at',
      ],
      dataset.stockBatches,
    );

    await insertBatch(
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
        'effective_at',
        'recorded_at',
      ],
      dataset.stockLedgerEntries,
    );

    console.info(
      `Seeded master data for tenant ${actualTenantId}: ` +
        `${dataset.categories.length} categories, ` +
        `${dataset.ingredients.length} ingredients, ` +
        `${dataset.menu.length} menu items, ` +
        `${dataset.recipeComponents.length} recipe components, ` +
        `${dataset.optionGroups.length} option groups, ` +
        `${dataset.optionChoices.length} option choices, ` +
        `${dataset.recipeOptionAdjustments.length} BOM adjustments, ` +
        `${dataset.tables.length} tables, ` +
        `${dataset.stockBatches.length} initial stock batches.`,
    );
  });
} finally {
  await dataSource.destroy();
}
