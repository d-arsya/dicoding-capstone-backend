import { randomUUID } from 'node:crypto';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePaymentAndPos20261112100000 implements MigrationInterface {
  name = 'CreatePaymentAndPos20261112100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_status_payment"',
    );

    await queryRunner.query(
      'ALTER TYPE "order_status" RENAME TO "order_status_v040"',
    );
    await queryRunner.query(
      "CREATE TYPE \"order_status\" AS ENUM ('pending_payment', 'paid', 'processing', 'ready', 'delivered', 'expired')",
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "status" DROP DEFAULT',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "status" TYPE "order_status" USING "status"::text::"order_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT \'pending_payment\'::"order_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "order_status_history" ALTER COLUMN "from_status" TYPE "order_status" USING "from_status"::text::"order_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "order_status_history" ALTER COLUMN "to_status" TYPE "order_status" USING "to_status"::text::"order_status"',
    );
    await queryRunner.query('DROP TYPE "order_status_v040"');

    await queryRunner.query(
      'ALTER TYPE "order_payment_status" RENAME TO "order_payment_status_v040"',
    );
    await queryRunner.query(
      "CREATE TYPE \"order_payment_status\" AS ENUM ('pending_payment', 'pending_proof', 'pending_verification', 'rejected', 'paid', 'expired')",
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "payment_status" TYPE "order_payment_status" USING "payment_status"::text::"order_payment_status"',
    );
    await queryRunner.query('DROP TYPE "order_payment_status_v040"');

    await queryRunner.query(`
      ALTER TABLE "orders"
        ADD COLUMN "actual_hpp" bigint,
        ADD COLUMN "hpp_complete" boolean,
        ADD COLUMN "paid_at" timestamptz,
        ADD COLUMN "paid_by" uuid,
        ADD CONSTRAINT "CK_orders_actual_hpp" CHECK ("actual_hpp" IS NULL OR "actual_hpp" >= 0),
        ADD CONSTRAINT "FK_orders_paid_by" FOREIGN KEY ("paid_by") REFERENCES "users"("id") ON DELETE SET NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "orders" ADD CONSTRAINT "CK_orders_status_payment_v050" CHECK (
        ("status" = 'pending_payment' AND (
          ("payment_method" = 'cash' AND "payment_status" = 'pending_payment')
          OR ("payment_method" = 'qris' AND "payment_status" IN ('pending_proof', 'pending_verification', 'rejected'))
        ))
        OR ("status" IN ('paid', 'processing', 'ready', 'delivered') AND "payment_status" = 'paid')
        OR ("status" = 'expired' AND "payment_status" = 'expired')
      )
    `);

    await queryRunner.query(`
      ALTER TABLE "order_items"
        ADD COLUMN "inventory_tracked" boolean NOT NULL DEFAULT false,
        ADD COLUMN "actual_hpp" bigint,
        ADD COLUMN "hpp_complete" boolean,
        ADD CONSTRAINT "CK_order_items_actual_hpp" CHECK ("actual_hpp" IS NULL OR "actual_hpp" >= 0)
    `);
    await queryRunner.query(`
      UPDATE "order_items" item
      SET "inventory_tracked" = EXISTS (
        SELECT 1 FROM "order_item_ingredient_snapshots" snapshot
        WHERE snapshot."order_item_id" = item."id"
      )
    `);

    await queryRunner.query(`
      CREATE TYPE "payment_proof_status" AS ENUM ('pending_verification', 'accepted', 'rejected')
    `);
    await queryRunner.query(`
      CREATE TYPE "payment_proof_rejection_code" AS ENUM ('unreadable', 'amount_mismatch', 'wrong_recipient', 'duplicate', 'other')
    `);
    await queryRunner.query(`
      CREATE TYPE "integration_outbox_status" AS ENUM ('pending', 'processing', 'delivered', 'dead_letter')
    `);

    await queryRunner.query(`
      CREATE TABLE "payments" (
        "id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "method" "order_payment_method" NOT NULL,
        "status" "order_payment_status" NOT NULL,
        "amount" bigint NOT NULL,
        "verified_by" uuid,
        "verified_at" timestamptz,
        "external_verification_confirmed" boolean NOT NULL DEFAULT false,
        "external_reference" varchar(120),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payments_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_payments_order" UNIQUE ("order_id"),
        CONSTRAINT "CK_payments_amount" CHECK ("amount" >= 0),
        CONSTRAINT "FK_payments_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_payments_verified_by" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    const orders = await queryRunner.query(
      'SELECT "id", "payment_method", "payment_status", "grand_total" FROM "orders"',
    );
    for (const order of orders as Array<Record<string, unknown>>) {
      await queryRunner.query(
        `INSERT INTO "payments" ("id", "order_id", "method", "status", "amount") VALUES ($1, $2, $3, $4, $5)`,
        [
          randomUUID(),
          order.id,
          order.payment_method,
          order.payment_status,
          order.grand_total,
        ],
      );
    }

    await queryRunner.query(`
      CREATE TABLE "payment_proof_attempts" (
        "id" uuid NOT NULL,
        "payment_id" uuid NOT NULL,
        "attempt_number" smallint NOT NULL,
        "storage_key" varchar(255) NOT NULL,
        "content_type" varchar(80) NOT NULL,
        "content_length" integer NOT NULL,
        "status" "payment_proof_status" NOT NULL,
        "rejection_code" "payment_proof_rejection_code",
        "rejection_note" varchar(200),
        "reviewed_by" uuid,
        "reviewed_at" timestamptz,
        "submitted_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_proof_attempts_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_payment_proof_attempts_payment_number" UNIQUE ("payment_id", "attempt_number"),
        CONSTRAINT "UQ_payment_proof_attempts_storage_key" UNIQUE ("storage_key"),
        CONSTRAINT "CK_payment_proof_attempts_number" CHECK ("attempt_number" BETWEEN 1 AND 3),
        CONSTRAINT "CK_payment_proof_attempts_size" CHECK ("content_length" > 0 AND "content_length" <= 5242880),
        CONSTRAINT "FK_payment_proof_attempts_payment" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_payment_proof_attempts_reviewer" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IX_payment_proof_attempts_review" ON "payment_proof_attempts" ("status", "submitted_at", "id")',
    );

    await queryRunner.query(`
      CREATE TABLE "payment_status_history" (
        "id" uuid NOT NULL,
        "payment_id" uuid NOT NULL,
        "from_status" "order_payment_status",
        "to_status" "order_payment_status" NOT NULL,
        "actor_kind" varchar(32) NOT NULL,
        "actor_user_id" uuid,
        "reason" varchar(200),
        "request_id" varchar(120),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_status_history_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_payment_status_history_payment" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_payment_status_history_actor" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    const payments = await queryRunner.query(
      'SELECT "id", "status" FROM "payments"',
    );
    for (const payment of payments as Array<Record<string, unknown>>) {
      await queryRunner.query(
        `INSERT INTO "payment_status_history" ("id", "payment_id", "from_status", "to_status", "actor_kind", "reason") VALUES ($1, $2, NULL, $3, 'system', 'migration_backfill')`,
        [randomUUID(), payment.id, payment.status],
      );
    }
    await queryRunner.query(
      'CREATE INDEX "IX_payment_status_history_payment" ON "payment_status_history" ("payment_id", "created_at", "id")',
    );

    await queryRunner.query(`
      CREATE TABLE "stock_consumptions" (
        "id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "order_item_id" uuid NOT NULL,
        "ingredient_snapshot_id" uuid NOT NULL,
        "stock_batch_id" uuid NOT NULL,
        "quantity" bigint NOT NULL,
        "cost" bigint NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_stock_consumptions_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_stock_consumptions_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "CK_stock_consumptions_cost" CHECK ("cost" >= 0),
        CONSTRAINT "FK_stock_consumptions_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_consumptions_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_consumptions_snapshot" FOREIGN KEY ("ingredient_snapshot_id") REFERENCES "order_item_ingredient_snapshots"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_consumptions_batch" FOREIGN KEY ("stock_batch_id") REFERENCES "stock_batches"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IX_stock_consumptions_order" ON "stock_consumptions" ("order_id", "order_item_id", "id")',
    );

    await queryRunner.query(`
      CREATE TABLE "inventory_shortages" (
        "id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "order_item_id" uuid NOT NULL,
        "ingredient_id" uuid NOT NULL,
        "ingredient_name_snapshot" varchar(160) NOT NULL,
        "required_quantity" bigint NOT NULL,
        "allocated_quantity" bigint NOT NULL,
        "missing_quantity" bigint NOT NULL,
        "resolved_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_inventory_shortages_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_inventory_shortages_required" CHECK ("required_quantity" > 0),
        CONSTRAINT "CK_inventory_shortages_allocated" CHECK ("allocated_quantity" >= 0 AND "allocated_quantity" <= "required_quantity"),
        CONSTRAINT "CK_inventory_shortages_missing" CHECK ("missing_quantity" = "required_quantity" - "allocated_quantity"),
        CONSTRAINT "FK_inventory_shortages_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_inventory_shortages_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_inventory_shortages_ingredient" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IX_inventory_shortages_open" ON "inventory_shortages" ("resolved_at", "created_at", "id")',
    );

    await queryRunner.query(`
      ALTER TABLE "idempotency_records"
        DROP CONSTRAINT "UQ_idempotency_records_scope",
        DROP CONSTRAINT "FK_idempotency_records_table",
        ADD COLUMN "scope_type" varchar(16) NOT NULL DEFAULT 'table',
        ADD COLUMN "scope_id" uuid
    `);
    await queryRunner.query(
      'UPDATE "idempotency_records" SET "scope_id" = "scope_table_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ALTER COLUMN "scope_id" SET NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP COLUMN "scope_table_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ADD CONSTRAINT "CK_idempotency_records_scope_type" CHECK ("scope_type" IN (\'table\', \'order\', \'user\'))',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ADD CONSTRAINT "UQ_idempotency_records_scope" UNIQUE ("scope_type", "scope_id", "operation", "idempotency_key")',
    );

    await queryRunner.query(`
      CREATE TABLE "integration_outbox" (
        "id" uuid NOT NULL,
        "destination_channel" varchar(160) NOT NULL,
        "event_type" varchar(80) NOT NULL,
        "aggregate_type" varchar(80) NOT NULL,
        "aggregate_id" uuid NOT NULL,
        "payload" jsonb NOT NULL,
        "status" "integration_outbox_status" NOT NULL DEFAULT 'pending',
        "attempts" integer NOT NULL DEFAULT 0,
        "next_attempt_at" timestamptz NOT NULL DEFAULT now(),
        "locked_until" timestamptz,
        "last_error_code" varchar(120),
        "delivered_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_integration_outbox_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_integration_outbox_attempts" CHECK ("attempts" >= 0)
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IX_integration_outbox_dispatch" ON "integration_outbox" ("status", "next_attempt_at", "locked_until", "created_at", "id")',
    );
    await queryRunner.query(
      'CREATE INDEX "IX_integration_outbox_aggregate" ON "integration_outbox" ("aggregate_type", "aggregate_id", "created_at", "id")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IX_integration_outbox_aggregate"');
    await queryRunner.query('DROP INDEX "IX_integration_outbox_dispatch"');
    await queryRunner.query('DROP TABLE "integration_outbox"');
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP CONSTRAINT "UQ_idempotency_records_scope"',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP CONSTRAINT "CK_idempotency_records_scope_type"',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ADD COLUMN "scope_table_id" uuid',
    );
    await queryRunner.query(
      'UPDATE "idempotency_records" SET "scope_table_id" = "scope_id" WHERE "scope_type" = \'table\'',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP COLUMN "scope_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP COLUMN "scope_type"',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ALTER COLUMN "scope_table_id" SET NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ADD CONSTRAINT "UQ_idempotency_records_scope" UNIQUE ("scope_table_id", "operation", "idempotency_key")',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ADD CONSTRAINT "FK_idempotency_records_table" FOREIGN KEY ("scope_table_id") REFERENCES "restaurant_tables"("id") ON DELETE CASCADE',
    );
    await queryRunner.query('DROP TABLE "inventory_shortages"');
    await queryRunner.query('DROP TABLE "stock_consumptions"');
    await queryRunner.query('DROP INDEX "IX_payment_status_history_payment"');
    await queryRunner.query('DROP TABLE "payment_status_history"');
    await queryRunner.query('DROP INDEX "IX_payment_proof_attempts_review"');
    await queryRunner.query('DROP TABLE "payment_proof_attempts"');
    await queryRunner.query('DROP TABLE "payments"');
    await queryRunner.query('DROP TYPE "integration_outbox_status"');
    await queryRunner.query('DROP TYPE "payment_proof_rejection_code"');
    await queryRunner.query('DROP TYPE "payment_proof_status"');
    await queryRunner.query(
      'ALTER TABLE "order_items" DROP CONSTRAINT "CK_order_items_actual_hpp"',
    );
    await queryRunner.query(
      'ALTER TABLE "order_items" DROP COLUMN "hpp_complete"',
    );
    await queryRunner.query(
      'ALTER TABLE "order_items" DROP COLUMN "actual_hpp"',
    );
    await queryRunner.query(
      'ALTER TABLE "order_items" DROP COLUMN "inventory_tracked"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_status_payment_v050"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "FK_orders_paid_by"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_actual_hpp"',
    );
    await queryRunner.query('ALTER TABLE "orders" DROP COLUMN "paid_by"');
    await queryRunner.query('ALTER TABLE "orders" DROP COLUMN "paid_at"');
    await queryRunner.query('ALTER TABLE "orders" DROP COLUMN "hpp_complete"');
    await queryRunner.query('ALTER TABLE "orders" DROP COLUMN "actual_hpp"');
    await queryRunner.query(
      'ALTER TYPE "order_payment_status" RENAME TO "order_payment_status_v050"',
    );
    await queryRunner.query(
      "CREATE TYPE \"order_payment_status\" AS ENUM ('pending_payment', 'pending_proof', 'expired')",
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "payment_status" TYPE "order_payment_status" USING "payment_status"::text::"order_payment_status"',
    );
    await queryRunner.query('DROP TYPE "order_payment_status_v050"');
    await queryRunner.query(
      'ALTER TYPE "order_status" RENAME TO "order_status_v050"',
    );
    await queryRunner.query(
      "CREATE TYPE \"order_status\" AS ENUM ('pending_payment', 'expired')",
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "status" DROP DEFAULT',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "status" TYPE "order_status" USING "status"::text::"order_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT \'pending_payment\'::"order_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "order_status_history" ALTER COLUMN "from_status" TYPE "order_status" USING "from_status"::text::"order_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "order_status_history" ALTER COLUMN "to_status" TYPE "order_status" USING "to_status"::text::"order_status"',
    );
    await queryRunner.query('DROP TYPE "order_status_v050"');
    await queryRunner.query(
      'ALTER TABLE "orders" ADD CONSTRAINT "CK_orders_status_payment" CHECK (("status" = \'pending_payment\' AND (("payment_method" = \'cash\' AND "payment_status" = \'pending_payment\') OR ("payment_method" = \'qris\' AND "payment_status" = \'pending_proof\'))) OR ("status" = \'expired\' AND "payment_status" = \'expired\'))',
    );
  }
}
