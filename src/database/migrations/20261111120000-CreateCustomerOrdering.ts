import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCustomerOrdering20261111120000 implements MigrationInterface {
  name = 'CreateCustomerOrdering20261111120000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "restaurant_config"
        ADD COLUMN "order_expiry_minutes" smallint NOT NULL DEFAULT 15,
        ADD COLUMN "qris_storage_key" varchar(500),
        ADD COLUMN "qris_payload" text,
        ADD CONSTRAINT "CK_restaurant_config_order_expiry"
          CHECK ("order_expiry_minutes" BETWEEN 5 AND 120),
        ADD CONSTRAINT "CK_restaurant_config_qris_pair"
          CHECK (("qris_storage_key" IS NULL) = ("qris_payload" IS NULL))
    `);

    await queryRunner.query(
      `CREATE TYPE "order_status" AS ENUM ('pending_payment', 'expired')`,
    );
    await queryRunner.query(
      `CREATE TYPE "order_payment_method" AS ENUM ('cash', 'qris')`,
    );
    await queryRunner.query(
      `CREATE TYPE "order_payment_status" AS ENUM ('pending_payment', 'pending_proof', 'expired')`,
    );
    await queryRunner.query(
      `CREATE TYPE "order_history_actor" AS ENUM ('customer', 'system', 'staff')`,
    );

    await queryRunner.query(`
      CREATE TABLE "invoice_counters" (
        "invoice_date" date NOT NULL,
        "last_value" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_invoice_counters_date" PRIMARY KEY ("invoice_date"),
        CONSTRAINT "CK_invoice_counters_value" CHECK ("last_value" BETWEEN 0 AND 9999)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "orders" (
        "id" uuid NOT NULL,
        "table_id" uuid NOT NULL,
        "table_code_snapshot" varchar(40) NOT NULL,
        "table_name_snapshot" varchar(120) NOT NULL,
        "public_token" varchar(128) NOT NULL,
        "customer_name" varchar(120),
        "customer_phone" varchar(20) NOT NULL,
        "status" "order_status" NOT NULL DEFAULT 'pending_payment',
        "payment_method" "order_payment_method" NOT NULL,
        "payment_status" "order_payment_status" NOT NULL,
        "invoice_date" date NOT NULL,
        "invoice_number" varchar(32) NOT NULL,
        "subtotal" bigint NOT NULL,
        "tax_rate_bps" integer NOT NULL,
        "tax_amount" bigint NOT NULL,
        "grand_total" bigint NOT NULL,
        "expires_at" timestamptz NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_orders_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_orders_public_token" UNIQUE ("public_token"),
        CONSTRAINT "UQ_orders_invoice_number" UNIQUE ("invoice_number"),
        CONSTRAINT "CK_orders_invoice_number" CHECK ("invoice_number" ~ '^[0-9]{8}-[0-9]{4}$'),
        CONSTRAINT "CK_orders_subtotal" CHECK ("subtotal" >= 0),
        CONSTRAINT "CK_orders_tax_bps" CHECK ("tax_rate_bps" BETWEEN 0 AND 10000),
        CONSTRAINT "CK_orders_tax_amount" CHECK ("tax_amount" >= 0),
        CONSTRAINT "CK_orders_grand_total" CHECK ("grand_total" = "subtotal" + "tax_amount"),
        CONSTRAINT "CK_orders_status_payment" CHECK (
          ("status" = 'pending_payment' AND (
            ("payment_method" = 'cash' AND "payment_status" = 'pending_payment')
            OR ("payment_method" = 'qris' AND "payment_status" = 'pending_proof')
          ))
          OR ("status" = 'expired' AND "payment_status" = 'expired')
        ),
        CONSTRAINT "FK_orders_table" FOREIGN KEY ("table_id") REFERENCES "restaurant_tables"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_orders_queue" ON "orders" ("status", "payment_status", "created_at", "id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_orders_table_pending" ON "orders" ("table_id", "status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_orders_expiry" ON "orders" ("status", "expires_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "order_items" (
        "id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "menu_name_snapshot" varchar(160) NOT NULL,
        "unit_price" bigint NOT NULL,
        "option_price_delta" bigint NOT NULL DEFAULT 0,
        "quantity" smallint NOT NULL,
        "line_total" bigint NOT NULL,
        "note" varchar(200),
        "sort_order" smallint NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_order_items_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_order_items_unit_price" CHECK ("unit_price" >= 0),
        CONSTRAINT "CK_order_items_option_delta" CHECK ("option_price_delta" >= 0),
        CONSTRAINT "CK_order_items_quantity" CHECK ("quantity" BETWEEN 1 AND 20),
        CONSTRAINT "CK_order_items_line_total" CHECK ("line_total" >= 0),
        CONSTRAINT "CK_order_items_sort_order" CHECK ("sort_order" >= 0),
        CONSTRAINT "FK_order_items_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_order_items_menu" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_order_items_order" ON "order_items" ("order_id", "sort_order", "id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "order_item_options" (
        "id" uuid NOT NULL,
        "order_item_id" uuid NOT NULL,
        "option_group_id" uuid NOT NULL,
        "option_choice_id" uuid NOT NULL,
        "group_name_snapshot" varchar(120) NOT NULL,
        "choice_name_snapshot" varchar(120) NOT NULL,
        "price_delta" bigint NOT NULL DEFAULT 0,
        "sort_order" smallint NOT NULL,
        CONSTRAINT "PK_order_item_options_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_order_item_options_choice" UNIQUE ("order_item_id", "option_choice_id"),
        CONSTRAINT "CK_order_item_options_delta" CHECK ("price_delta" >= 0),
        CONSTRAINT "CK_order_item_options_sort_order" CHECK ("sort_order" >= 0),
        CONSTRAINT "FK_order_item_options_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_order_item_options_group" FOREIGN KEY ("option_group_id") REFERENCES "menu_option_groups"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_order_item_options_choice" FOREIGN KEY ("option_choice_id") REFERENCES "menu_option_choices"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "order_status_history" (
        "id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "from_status" "order_status",
        "to_status" "order_status" NOT NULL,
        "actor_kind" "order_history_actor" NOT NULL,
        "actor_user_id" uuid,
        "reason" varchar(200),
        "request_id" varchar(120),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_order_status_history_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_order_status_history_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_order_status_history_actor" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_order_status_history_order" ON "order_status_history" ("order_id", "created_at", "id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "idempotency_records" (
        "id" uuid NOT NULL,
        "scope_table_id" uuid NOT NULL,
        "operation" varchar(80) NOT NULL,
        "idempotency_key" varchar(100) NOT NULL,
        "request_hash" char(64) NOT NULL,
        "resource_id" uuid NOT NULL,
        "response_status" smallint NOT NULL,
        "response_body" jsonb NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "expires_at" timestamptz NOT NULL,
        CONSTRAINT "PK_idempotency_records_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_idempotency_records_scope" UNIQUE ("scope_table_id", "operation", "idempotency_key"),
        CONSTRAINT "FK_idempotency_records_table" FOREIGN KEY ("scope_table_id") REFERENCES "restaurant_tables"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_idempotency_records_order" FOREIGN KEY ("resource_id") REFERENCES "orders"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_idempotency_records_expiry" ON "idempotency_records" ("expires_at")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IX_idempotency_records_expiry"');
    await queryRunner.query('DROP TABLE "idempotency_records"');
    await queryRunner.query('DROP INDEX "IX_order_status_history_order"');
    await queryRunner.query('DROP TABLE "order_status_history"');
    await queryRunner.query('DROP TABLE "order_item_options"');
    await queryRunner.query('DROP INDEX "IX_order_items_order"');
    await queryRunner.query('DROP TABLE "order_items"');
    await queryRunner.query('DROP INDEX "IX_orders_expiry"');
    await queryRunner.query('DROP INDEX "IX_orders_table_pending"');
    await queryRunner.query('DROP INDEX "IX_orders_queue"');
    await queryRunner.query('DROP TABLE "orders"');
    await queryRunner.query('DROP TABLE "invoice_counters"');
    await queryRunner.query('DROP TYPE "order_history_actor"');
    await queryRunner.query('DROP TYPE "order_payment_status"');
    await queryRunner.query('DROP TYPE "order_payment_method"');
    await queryRunner.query('DROP TYPE "order_status"');
    await queryRunner.query(`
      ALTER TABLE "restaurant_config"
        DROP CONSTRAINT "CK_restaurant_config_qris_pair",
        DROP CONSTRAINT "CK_restaurant_config_order_expiry",
        DROP COLUMN "qris_payload",
        DROP COLUMN "qris_storage_key",
        DROP COLUMN "order_expiry_minutes"
    `);
  }
}
