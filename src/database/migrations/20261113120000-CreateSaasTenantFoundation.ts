import type { MigrationInterface, QueryRunner } from 'typeorm';

const LEGACY_TENANT_ID = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

const TENANT_TABLES = [
  'users',
  'auth_sessions',
  'audit_logs',
  'tax_rates',
  'categories',
  'menu_items',
  'menu_option_groups',
  'menu_option_choices',
  'restaurant_tables',
  'invoice_counters',
  'orders',
  'order_items',
  'order_item_options',
  'order_status_history',
  'idempotency_records',
  'ingredients',
  'purchases',
  'purchase_items',
  'stock_batches',
  'stock_ledger_entries',
  'menu_recipes',
  'menu_recipe_components',
  'menu_recipe_option_adjustments',
  'order_item_ingredient_snapshots',
  'payments',
  'payment_proof_attempts',
  'payment_status_history',
  'stock_consumptions',
  'inventory_shortages',
  'integration_outbox',
] as const;

const ID_TABLES = TENANT_TABLES.filter(
  (table) => table !== 'invoice_counters' && table !== 'menu_recipes',
);

const COMPOSITE_FOREIGN_KEYS = [
  ['auth_sessions', 'user_id', 'users', 'id'],
  ['audit_logs', 'actor_user_id', 'users', 'id'],
  ['tax_rates', 'created_by', 'users', 'id'],
  ['tax_rates', 'cancelled_by', 'users', 'id'],
  ['menu_items', 'category_id', 'categories', 'id'],
  ['menu_option_groups', 'menu_item_id', 'menu_items', 'id'],
  ['menu_option_choices', 'group_id', 'menu_option_groups', 'id'],
  ['orders', 'table_id', 'restaurant_tables', 'id'],
  ['orders', 'paid_by', 'users', 'id'],
  ['order_items', 'order_id', 'orders', 'id'],
  ['order_items', 'menu_item_id', 'menu_items', 'id'],
  ['order_item_options', 'order_item_id', 'order_items', 'id'],
  ['order_item_options', 'option_group_id', 'menu_option_groups', 'id'],
  ['order_item_options', 'option_choice_id', 'menu_option_choices', 'id'],
  ['order_status_history', 'order_id', 'orders', 'id'],
  ['order_status_history', 'actor_user_id', 'users', 'id'],
  ['purchases', 'created_by', 'users', 'id'],
  ['purchases', 'received_by', 'users', 'id'],
  ['purchases', 'cancelled_by', 'users', 'id'],
  ['purchase_items', 'purchase_id', 'purchases', 'id'],
  ['purchase_items', 'ingredient_id', 'ingredients', 'id'],
  ['stock_batches', 'ingredient_id', 'ingredients', 'id'],
  ['stock_batches', 'purchase_item_id', 'purchase_items', 'id'],
  ['stock_ledger_entries', 'ingredient_id', 'ingredients', 'id'],
  ['stock_ledger_entries', 'batch_id', 'stock_batches', 'id'],
  ['stock_ledger_entries', 'actor_user_id', 'users', 'id'],
  ['menu_recipes', 'menu_item_id', 'menu_items', 'id'],
  ['menu_recipes', 'updated_by', 'users', 'id'],
  ['menu_recipe_components', 'menu_item_id', 'menu_recipes', 'menu_item_id'],
  ['menu_recipe_components', 'ingredient_id', 'ingredients', 'id'],
  [
    'menu_recipe_option_adjustments',
    'option_choice_id',
    'menu_option_choices',
    'id',
  ],
  ['menu_recipe_option_adjustments', 'ingredient_id', 'ingredients', 'id'],
  ['order_item_ingredient_snapshots', 'order_item_id', 'order_items', 'id'],
  ['order_item_ingredient_snapshots', 'ingredient_id', 'ingredients', 'id'],
  ['payments', 'order_id', 'orders', 'id'],
  ['payments', 'verified_by', 'users', 'id'],
  ['payment_proof_attempts', 'payment_id', 'payments', 'id'],
  ['payment_proof_attempts', 'reviewed_by', 'users', 'id'],
  ['payment_status_history', 'payment_id', 'payments', 'id'],
  ['payment_status_history', 'actor_user_id', 'users', 'id'],
  ['stock_consumptions', 'order_id', 'orders', 'id'],
  ['stock_consumptions', 'order_item_id', 'order_items', 'id'],
  [
    'stock_consumptions',
    'ingredient_snapshot_id',
    'order_item_ingredient_snapshots',
    'id',
  ],
  ['stock_consumptions', 'stock_batch_id', 'stock_batches', 'id'],
  ['inventory_shortages', 'order_id', 'orders', 'id'],
  ['inventory_shortages', 'order_item_id', 'order_items', 'id'],
  ['inventory_shortages', 'ingredient_id', 'ingredients', 'id'],
] as const;

function compositeForeignKeyName(table: string, column: string): string {
  return `FK_${table}_${column}_tenant`;
}

export class CreateSaasTenantFoundation20261113120000 implements MigrationInterface {
  name = 'CreateSaasTenantFoundation20261113120000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "tenant_status" AS ENUM ('pending', 'active', 'inactive')`,
    );
    await queryRunner.query(
      'ALTER TABLE "restaurant_config" RENAME TO "tenants"',
    );
    await queryRunner.query(`
      ALTER TABLE "tenants"
        DROP CONSTRAINT "CK_restaurant_config_singleton",
        DROP CONSTRAINT "UQ_restaurant_config_singleton",
        DROP COLUMN "singleton_key",
        ADD COLUMN "slug" varchar(80),
        ADD COLUMN "hostname" varchar(253),
        ADD COLUMN "status" "tenant_status"
    `);
    await queryRunner.query(
      `UPDATE "tenants" SET "slug" = 'banyubening', "hostname" = 'banyubening.tumbass.my.id', "status" = 'active' WHERE "id" = $1`,
      [LEGACY_TENANT_ID],
    );
    await queryRunner.query(`
      ALTER TABLE "tenants"
        ALTER COLUMN "slug" SET NOT NULL,
        ALTER COLUMN "hostname" SET NOT NULL,
        ALTER COLUMN "status" SET NOT NULL,
        ADD CONSTRAINT "UQ_tenants_slug" UNIQUE ("slug"),
        ADD CONSTRAINT "UQ_tenants_hostname" UNIQUE ("hostname")
    `);
    await queryRunner.query(
      `UPDATE "tenants" SET "qr_base_url" = 'https://www.tumbass.my.id/menu' WHERE "id" = $1`,
      [LEGACY_TENANT_ID],
    );

    for (const table of TENANT_TABLES) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD COLUMN "tenant_id" uuid`,
      );
      await queryRunner.query(`UPDATE "${table}" SET "tenant_id" = $1`, [
        LEGACY_TENANT_ID,
      ]);
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "tenant_id" SET NOT NULL`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "FK_${table}_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT`,
      );
      await queryRunner.query(
        `CREATE INDEX "IX_${table}_tenant" ON "${table}" ("tenant_id")`,
      );
    }

    await queryRunner.query(
      'ALTER TABLE "users" ADD COLUMN "must_change_password" boolean NOT NULL DEFAULT false',
    );

    for (const table of ID_TABLES) {
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_${table}_tenant_id" ON "${table}" ("tenant_id", "id")`,
      );
    }
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_menu_recipes_tenant_id" ON "menu_recipes" ("tenant_id", "menu_item_id")',
    );

    for (const [
      table,
      column,
      parentTable,
      parentColumn,
    ] of COMPOSITE_FOREIGN_KEYS) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${compositeForeignKeyName(table, column)}" FOREIGN KEY ("tenant_id", "${column}") REFERENCES "${parentTable}"("tenant_id", "${parentColumn}") ON DELETE NO ACTION`,
      );
    }

    await queryRunner.query(
      'ALTER TABLE "invoice_counters" DROP CONSTRAINT "PK_invoice_counters_date", ADD CONSTRAINT "PK_invoice_counters_tenant_date" PRIMARY KEY ("tenant_id", "invoice_date")',
    );

    await queryRunner.query('DROP INDEX "UQ_categories_name_lower"');
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_categories_tenant_name_lower" ON "categories" ("tenant_id", LOWER("name"))',
    );
    await queryRunner.query('DROP INDEX "UQ_ingredients_name_lower"');
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_ingredients_tenant_name_lower" ON "ingredients" ("tenant_id", LOWER("name"))',
    );
    await queryRunner.query(
      'ALTER TABLE "restaurant_tables" DROP CONSTRAINT "UQ_restaurant_tables_code", ADD CONSTRAINT "UQ_restaurant_tables_tenant_code" UNIQUE ("tenant_id", "code")',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "UQ_orders_invoice_number", ADD CONSTRAINT "UQ_orders_tenant_invoice_number" UNIQUE ("tenant_id", "invoice_number")',
    );
    await queryRunner.query(
      'ALTER TABLE "tax_rates" DROP CONSTRAINT "UQ_tax_rates_effective_from", ADD CONSTRAINT "UQ_tax_rates_tenant_effective_from" UNIQUE ("tenant_id", "effective_from")',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP CONSTRAINT "UQ_idempotency_records_scope", ADD CONSTRAINT "UQ_idempotency_records_tenant_scope" UNIQUE ("tenant_id", "scope_type", "scope_id", "operation", "idempotency_key")',
    );
    await queryRunner.query(
      'ALTER TABLE "purchases" DROP CONSTRAINT "UQ_purchases_receive_idempotency", ADD CONSTRAINT "UQ_purchases_tenant_receive_idempotency" UNIQUE ("tenant_id", "receive_idempotency_key")',
    );
    await queryRunner.query(
      'ALTER TABLE "payment_proof_attempts" DROP CONSTRAINT "UQ_payment_proof_attempts_storage_key", ADD CONSTRAINT "UQ_payment_proof_attempts_tenant_storage_key" UNIQUE ("tenant_id", "storage_key")',
    );
    await queryRunner.query(
      'ALTER TABLE "payment_proof_attempts" DROP CONSTRAINT "UQ_payment_proof_attempts_payment_number", ADD CONSTRAINT "UQ_payment_proof_attempts_tenant_payment_number" UNIQUE ("tenant_id", "payment_id", "attempt_number")',
    );
    await queryRunner.query(
      'ALTER TABLE "menu_recipe_components" DROP CONSTRAINT "UQ_menu_recipe_components_ingredient", ADD CONSTRAINT "UQ_menu_recipe_components_tenant_ingredient" UNIQUE ("tenant_id", "menu_item_id", "ingredient_id")',
    );
    await queryRunner.query(
      'ALTER TABLE "menu_recipe_option_adjustments" DROP CONSTRAINT "UQ_menu_recipe_option_adjustments_ingredient", ADD CONSTRAINT "UQ_menu_recipe_option_adjustments_tenant_ingredient" UNIQUE ("tenant_id", "option_choice_id", "ingredient_id")',
    );

    await queryRunner.query(`
      CREATE TABLE "platform_audit_logs" (
        "id" uuid NOT NULL,
        "operator_email" varchar(320) NOT NULL,
        "action" varchar(80) NOT NULL,
        "target_tenant_id" uuid,
        "request_id" varchar(120),
        "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_platform_audit_logs_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_platform_audit_logs_tenant" FOREIGN KEY ("target_tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IX_platform_audit_logs_created" ON "platform_audit_logs" ("created_at", "id")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "platform_audit_logs"');

    await queryRunner.query(
      'ALTER TABLE "menu_recipe_option_adjustments" DROP CONSTRAINT "UQ_menu_recipe_option_adjustments_tenant_ingredient", ADD CONSTRAINT "UQ_menu_recipe_option_adjustments_ingredient" UNIQUE ("option_choice_id", "ingredient_id")',
    );
    await queryRunner.query(
      'ALTER TABLE "menu_recipe_components" DROP CONSTRAINT "UQ_menu_recipe_components_tenant_ingredient", ADD CONSTRAINT "UQ_menu_recipe_components_ingredient" UNIQUE ("menu_item_id", "ingredient_id")',
    );
    await queryRunner.query(
      'ALTER TABLE "payment_proof_attempts" DROP CONSTRAINT "UQ_payment_proof_attempts_tenant_payment_number", ADD CONSTRAINT "UQ_payment_proof_attempts_payment_number" UNIQUE ("payment_id", "attempt_number")',
    );

    await queryRunner.query(
      'ALTER TABLE "payment_proof_attempts" DROP CONSTRAINT "UQ_payment_proof_attempts_tenant_storage_key", ADD CONSTRAINT "UQ_payment_proof_attempts_storage_key" UNIQUE ("storage_key")',
    );
    await queryRunner.query(
      'ALTER TABLE "purchases" DROP CONSTRAINT "UQ_purchases_tenant_receive_idempotency", ADD CONSTRAINT "UQ_purchases_receive_idempotency" UNIQUE ("receive_idempotency_key")',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP CONSTRAINT "UQ_idempotency_records_tenant_scope", ADD CONSTRAINT "UQ_idempotency_records_scope" UNIQUE ("scope_type", "scope_id", "operation", "idempotency_key")',
    );
    await queryRunner.query(
      'ALTER TABLE "tax_rates" DROP CONSTRAINT "UQ_tax_rates_tenant_effective_from", ADD CONSTRAINT "UQ_tax_rates_effective_from" UNIQUE ("effective_from")',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "UQ_orders_tenant_invoice_number", ADD CONSTRAINT "UQ_orders_invoice_number" UNIQUE ("invoice_number")',
    );
    await queryRunner.query(
      'ALTER TABLE "restaurant_tables" DROP CONSTRAINT "UQ_restaurant_tables_tenant_code", ADD CONSTRAINT "UQ_restaurant_tables_code" UNIQUE ("code")',
    );
    await queryRunner.query('DROP INDEX "UQ_ingredients_tenant_name_lower"');
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_ingredients_name_lower" ON "ingredients" (LOWER("name"))',
    );
    await queryRunner.query('DROP INDEX "UQ_categories_tenant_name_lower"');
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_categories_name_lower" ON "categories" (LOWER("name"))',
    );
    await queryRunner.query(
      'ALTER TABLE "invoice_counters" DROP CONSTRAINT "PK_invoice_counters_tenant_date", ADD CONSTRAINT "PK_invoice_counters_date" PRIMARY KEY ("invoice_date")',
    );

    for (const [table, column] of [...COMPOSITE_FOREIGN_KEYS].reverse()) {
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT "${compositeForeignKeyName(table, column)}"`,
      );
    }
    await queryRunner.query('DROP INDEX "UQ_menu_recipes_tenant_id"');
    for (const table of [...ID_TABLES].reverse()) {
      await queryRunner.query(`DROP INDEX "UQ_${table}_tenant_id"`);
    }
    await queryRunner.query(
      'ALTER TABLE "users" DROP COLUMN "must_change_password"',
    );

    for (const table of [...TENANT_TABLES].reverse()) {
      await queryRunner.query(`DROP INDEX "IX_${table}_tenant"`);
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT "FK_${table}_tenant", DROP COLUMN "tenant_id"`,
      );
    }

    await queryRunner.query(`
      ALTER TABLE "tenants"
        DROP CONSTRAINT "UQ_tenants_hostname",
        DROP CONSTRAINT "UQ_tenants_slug",
        DROP COLUMN "status",
        DROP COLUMN "hostname",
        DROP COLUMN "slug",
        ADD COLUMN "singleton_key" smallint NOT NULL DEFAULT 1,
        ADD CONSTRAINT "CK_restaurant_config_singleton" CHECK ("singleton_key" = 1),
        ADD CONSTRAINT "UQ_restaurant_config_singleton" UNIQUE ("singleton_key")
    `);
    await queryRunner.query(
      'ALTER TABLE "tenants" RENAME TO "restaurant_config"',
    );
    await queryRunner.query('DROP TYPE "tenant_status"');
  }
}
