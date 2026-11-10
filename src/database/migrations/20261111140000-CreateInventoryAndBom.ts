import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateInventoryAndBom20261111140000 implements MigrationInterface {
  name = 'CreateInventoryAndBom20261111140000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "ingredient_base_unit" AS ENUM ('gram', 'milliliter', 'piece')`,
    );
    await queryRunner.query(
      `CREATE TYPE "purchase_status" AS ENUM ('draft', 'received', 'cancelled')`,
    );

    await queryRunner.query(`
      CREATE TABLE "ingredients" (
        "id" uuid NOT NULL,
        "name" varchar(160) NOT NULL,
        "base_unit" "ingredient_base_unit" NOT NULL,
        "requires_expiry" boolean NOT NULL DEFAULT false,
        "low_stock_threshold" bigint NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ingredients_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_ingredients_low_stock_threshold" CHECK ("low_stock_threshold" >= 0)
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ingredients_name_lower" ON "ingredients" (LOWER("name"))`,
    );

    await queryRunner.query(`
      CREATE TABLE "purchases" (
        "id" uuid NOT NULL,
        "status" "purchase_status" NOT NULL DEFAULT 'draft',
        "purchased_on" date NOT NULL,
        "supplier_name" varchar(160),
        "reference_number" varchar(120),
        "note" varchar(500),
        "created_by" uuid NOT NULL,
        "received_by" uuid,
        "received_at" timestamptz,
        "recorded_received_at" timestamptz,
        "cancelled_by" uuid,
        "cancelled_at" timestamptz,
        "receive_idempotency_key" uuid,
        "receive_request_hash" char(64),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_purchases_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_purchases_receive_idempotency" UNIQUE ("receive_idempotency_key"),
        CONSTRAINT "FK_purchases_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_purchases_received_by" FOREIGN KEY ("received_by") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_purchases_cancelled_by" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_purchases_status_date" ON "purchases" ("status", "purchased_on", "id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "purchase_items" (
        "id" uuid NOT NULL,
        "purchase_id" uuid NOT NULL,
        "ingredient_id" uuid NOT NULL,
        "ingredient_name_snapshot" varchar(160) NOT NULL,
        "base_unit_snapshot" varchar(32) NOT NULL,
        "quantity" bigint NOT NULL,
        "total_cost" bigint NOT NULL,
        "expires_on" date,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_purchase_items_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_purchase_items_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "CK_purchase_items_total_cost" CHECK ("total_cost" >= 0),
        CONSTRAINT "FK_purchase_items_purchase" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_purchase_items_ingredient" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_purchase_items_purchase" ON "purchase_items" ("purchase_id", "id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "stock_batches" (
        "id" uuid NOT NULL,
        "ingredient_id" uuid NOT NULL,
        "purchase_item_id" uuid NOT NULL,
        "original_quantity" bigint NOT NULL,
        "remaining_quantity" bigint NOT NULL,
        "original_cost" bigint NOT NULL,
        "remaining_cost" bigint NOT NULL,
        "expires_on" date,
        "received_at" timestamptz NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_stock_batches_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_stock_batches_purchase_item" UNIQUE ("purchase_item_id"),
        CONSTRAINT "CK_stock_batches_original_quantity" CHECK ("original_quantity" > 0),
        CONSTRAINT "CK_stock_batches_remaining_quantity" CHECK ("remaining_quantity" BETWEEN 0 AND "original_quantity"),
        CONSTRAINT "CK_stock_batches_original_cost" CHECK ("original_cost" >= 0),
        CONSTRAINT "CK_stock_batches_remaining_cost" CHECK ("remaining_cost" BETWEEN 0 AND "original_cost"),
        CONSTRAINT "FK_stock_batches_ingredient" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_batches_purchase_item" FOREIGN KEY ("purchase_item_id") REFERENCES "purchase_items"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_stock_batches_fefo" ON "stock_batches" ("ingredient_id", "expires_on", "received_at", "id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "stock_ledger_entries" (
        "id" uuid NOT NULL,
        "ingredient_id" uuid NOT NULL,
        "batch_id" uuid NOT NULL,
        "movement_type" varchar(48) NOT NULL,
        "quantity_delta" bigint NOT NULL,
        "cost_delta" bigint NOT NULL,
        "source_type" varchar(48) NOT NULL,
        "source_id" uuid NOT NULL,
        "actor_user_id" uuid,
        "request_id" varchar(120),
        "effective_at" timestamptz NOT NULL,
        "recorded_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_stock_ledger_entries_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_stock_ledger_ingredient" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_ledger_batch" FOREIGN KEY ("batch_id") REFERENCES "stock_batches"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_ledger_actor" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_stock_ledger_source" ON "stock_ledger_entries" ("movement_type", "source_type", "source_id", "batch_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_stock_ledger_ingredient_time" ON "stock_ledger_entries" ("ingredient_id", "effective_at", "id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "menu_recipes" (
        "menu_item_id" uuid NOT NULL,
        "revision" integer NOT NULL DEFAULT 1,
        "updated_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_menu_recipes_menu_item" PRIMARY KEY ("menu_item_id"),
        CONSTRAINT "CK_menu_recipes_revision" CHECK ("revision" >= 1),
        CONSTRAINT "FK_menu_recipes_menu_item" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_menu_recipes_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "menu_recipe_components" (
        "id" uuid NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "ingredient_id" uuid NOT NULL,
        "quantity" bigint NOT NULL,
        CONSTRAINT "PK_menu_recipe_components_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_menu_recipe_components_ingredient" UNIQUE ("menu_item_id", "ingredient_id"),
        CONSTRAINT "CK_menu_recipe_components_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "FK_menu_recipe_components_recipe" FOREIGN KEY ("menu_item_id") REFERENCES "menu_recipes"("menu_item_id") ON DELETE CASCADE,
        CONSTRAINT "FK_menu_recipe_components_ingredient" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "menu_recipe_option_adjustments" (
        "id" uuid NOT NULL,
        "option_choice_id" uuid NOT NULL,
        "ingredient_id" uuid NOT NULL,
        "quantity_delta" bigint NOT NULL,
        CONSTRAINT "PK_menu_recipe_option_adjustments_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_menu_recipe_option_adjustments_ingredient" UNIQUE ("option_choice_id", "ingredient_id"),
        CONSTRAINT "CK_menu_recipe_option_adjustments_delta" CHECK ("quantity_delta" <> 0),
        CONSTRAINT "FK_menu_recipe_option_adjustments_choice" FOREIGN KEY ("option_choice_id") REFERENCES "menu_option_choices"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_menu_recipe_option_adjustments_ingredient" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_menu_recipe_option_adjustments_choice" ON "menu_recipe_option_adjustments" ("option_choice_id", "ingredient_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "order_item_ingredient_snapshots" (
        "id" uuid NOT NULL,
        "order_item_id" uuid NOT NULL,
        "ingredient_id" uuid NOT NULL,
        "ingredient_name_snapshot" varchar(160) NOT NULL,
        "base_unit_snapshot" varchar(32) NOT NULL,
        "recipe_revision" integer NOT NULL,
        "quantity_per_unit" bigint NOT NULL,
        "total_quantity" bigint NOT NULL,
        CONSTRAINT "PK_order_item_ingredient_snapshots_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_order_item_ingredient_snapshots_quantity" CHECK ("quantity_per_unit" > 0 AND "total_quantity" > 0),
        CONSTRAINT "FK_order_item_ingredient_snapshots_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_order_item_ingredient_snapshots_ingredient" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_order_item_ingredient_snapshots_ingredient" ON "order_item_ingredient_snapshots" ("order_item_id", "ingredient_id")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX "UQ_order_item_ingredient_snapshots_ingredient"',
    );
    await queryRunner.query('DROP TABLE "order_item_ingredient_snapshots"');
    await queryRunner.query(
      'DROP INDEX "IX_menu_recipe_option_adjustments_choice"',
    );
    await queryRunner.query('DROP TABLE "menu_recipe_option_adjustments"');
    await queryRunner.query('DROP TABLE "menu_recipe_components"');
    await queryRunner.query('DROP TABLE "menu_recipes"');
    await queryRunner.query('DROP INDEX "IX_stock_ledger_ingredient_time"');
    await queryRunner.query('DROP INDEX "UQ_stock_ledger_source"');
    await queryRunner.query('DROP TABLE "stock_ledger_entries"');
    await queryRunner.query('DROP INDEX "IX_stock_batches_fefo"');
    await queryRunner.query('DROP TABLE "stock_batches"');
    await queryRunner.query('DROP INDEX "IX_purchase_items_purchase"');
    await queryRunner.query('DROP TABLE "purchase_items"');
    await queryRunner.query('DROP INDEX "IX_purchases_status_date"');
    await queryRunner.query('DROP TABLE "purchases"');
    await queryRunner.query('DROP INDEX "UQ_ingredients_name_lower"');
    await queryRunner.query('DROP TABLE "ingredients"');
    await queryRunner.query('DROP TYPE "purchase_status"');
    await queryRunner.query('DROP TYPE "ingredient_base_unit"');
  }
}
