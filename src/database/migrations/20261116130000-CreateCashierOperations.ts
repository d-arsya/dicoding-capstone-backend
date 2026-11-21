import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCashierOperations20261116130000 implements MigrationInterface {
  name = 'CreateCashierOperations20261116130000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_status_payment_v050"',
    );

    await queryRunner.query(
      'ALTER TYPE "order_status" RENAME TO "order_status_v070"',
    );
    await queryRunner.query(
      "CREATE TYPE \"order_status\" AS ENUM ('pending_payment', 'paid', 'processing', 'ready', 'delivered', 'expired', 'voided')",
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
    await queryRunner.query('DROP TYPE "order_status_v070"');

    await queryRunner.query(
      'ALTER TYPE "order_payment_status" RENAME TO "order_payment_status_v070"',
    );
    await queryRunner.query(
      "CREATE TYPE \"order_payment_status\" AS ENUM ('pending_payment', 'pending_proof', 'pending_verification', 'rejected', 'paid', 'expired', 'voided')",
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "payment_status" TYPE "order_payment_status" USING "payment_status"::text::"order_payment_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "payments" ALTER COLUMN "status" TYPE "order_payment_status" USING "status"::text::"order_payment_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "payment_status_history" ALTER COLUMN "from_status" TYPE "order_payment_status" USING "from_status"::text::"order_payment_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "payment_status_history" ALTER COLUMN "to_status" TYPE "order_payment_status" USING "to_status"::text::"order_payment_status"',
    );
    await queryRunner.query('DROP TYPE "order_payment_status_v070"');

    await queryRunner.query(
      'ALTER TYPE "payment_proof_status" RENAME TO "payment_proof_status_v070"',
    );
    await queryRunner.query(
      "CREATE TYPE \"payment_proof_status\" AS ENUM ('pending_verification', 'accepted', 'rejected', 'cancelled')",
    );
    await queryRunner.query(
      'ALTER TABLE "payment_proof_attempts" ALTER COLUMN "status" TYPE "payment_proof_status" USING "status"::text::"payment_proof_status"',
    );
    await queryRunner.query('DROP TYPE "payment_proof_status_v070"');

    await queryRunner.query(
      "CREATE TYPE \"order_source\" AS ENUM ('customer', 'cashier')",
    );
    await queryRunner.query(`
      ALTER TABLE "orders"
        ADD COLUMN "source" "order_source" NOT NULL DEFAULT 'customer',
        ADD COLUMN "created_by" uuid,
        ADD COLUMN "source_order_id" uuid,
        ADD COLUMN "voided_at" timestamptz,
        ADD COLUMN "voided_by" uuid,
        ADD COLUMN "void_authorized_by" uuid,
        ADD COLUMN "void_reason" varchar(200),
        ADD CONSTRAINT "CK_orders_source_actor" CHECK (
          ("source" = 'customer' AND "created_by" IS NULL AND "source_order_id" IS NULL)
          OR ("source" = 'cashier' AND "created_by" IS NOT NULL AND "source_order_id" IS NOT NULL)
        ),
        ADD CONSTRAINT "CK_orders_void_metadata" CHECK (
          ("status" = 'voided' AND "voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_authorized_by" IS NOT NULL AND "void_reason" IS NOT NULL)
          OR ("status" <> 'voided' AND "voided_at" IS NULL AND "voided_by" IS NULL AND "void_authorized_by" IS NULL AND "void_reason" IS NULL)
        )
    `);
    await queryRunner.query(
      'ALTER TABLE "orders" ADD CONSTRAINT "FK_orders_created_by_tenant" FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ADD CONSTRAINT "FK_orders_source_order_id_tenant" FOREIGN KEY ("tenant_id", "source_order_id") REFERENCES "orders"("tenant_id", "id") ON DELETE NO ACTION',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ADD CONSTRAINT "FK_orders_voided_by_tenant" FOREIGN KEY ("tenant_id", "voided_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ADD CONSTRAINT "FK_orders_void_authorized_by_tenant" FOREIGN KEY ("tenant_id", "void_authorized_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION',
    );
    await queryRunner.query(
      'CREATE INDEX "IX_orders_tenant_source_order" ON "orders" ("tenant_id", "source_order_id") WHERE "source_order_id" IS NOT NULL',
    );

    await queryRunner.query(`
      CREATE TABLE "cashier_shifts" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "opened_by" uuid NOT NULL,
        "closed_by" uuid,
        "opened_at" timestamptz NOT NULL,
        "closed_at" timestamptz,
        "opening_cash" bigint NOT NULL,
        "counted_cash" bigint,
        "cash_sales" bigint,
        "qris_sales" bigint,
        "transaction_count" integer,
        "expected_cash" bigint,
        "variance" bigint,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cashier_shifts_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_cashier_shifts_tenant_id" UNIQUE ("tenant_id", "id"),
        CONSTRAINT "FK_cashier_shifts_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_cashier_shifts_opened_by_tenant" FOREIGN KEY ("tenant_id", "opened_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION,
        CONSTRAINT "FK_cashier_shifts_closed_by_tenant" FOREIGN KEY ("tenant_id", "closed_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION,
        CONSTRAINT "CK_cashier_shifts_money" CHECK ("opening_cash" >= 0 AND ("counted_cash" IS NULL OR "counted_cash" >= 0) AND ("cash_sales" IS NULL OR "cash_sales" >= 0) AND ("qris_sales" IS NULL OR "qris_sales" >= 0)),
        CONSTRAINT "CK_cashier_shifts_close" CHECK (
          ("closed_at" IS NULL AND "closed_by" IS NULL AND "counted_cash" IS NULL AND "cash_sales" IS NULL AND "qris_sales" IS NULL AND "transaction_count" IS NULL AND "expected_cash" IS NULL AND "variance" IS NULL)
          OR ("closed_at" IS NOT NULL AND "closed_by" IS NOT NULL AND "counted_cash" IS NOT NULL AND "cash_sales" IS NOT NULL AND "qris_sales" IS NOT NULL AND "transaction_count" IS NOT NULL AND "expected_cash" IS NOT NULL AND "variance" IS NOT NULL)
        )
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_cashier_shifts_tenant_open" ON "cashier_shifts" ("tenant_id") WHERE "closed_at" IS NULL',
    );
    await queryRunner.query(
      'CREATE INDEX "IX_cashier_shifts_tenant_opened" ON "cashier_shifts" ("tenant_id", "opened_at" DESC, "id" DESC)',
    );

    await queryRunner.query(
      'ALTER TABLE "payments" ADD COLUMN "shift_id" uuid',
    );
    await queryRunner.query(
      'ALTER TABLE "payments" ADD CONSTRAINT "FK_payments_shift_id_tenant" FOREIGN KEY ("tenant_id", "shift_id") REFERENCES "cashier_shifts"("tenant_id", "id") ON DELETE NO ACTION',
    );
    await queryRunner.query(
      'CREATE INDEX "IX_payments_tenant_shift" ON "payments" ("tenant_id", "shift_id") WHERE "shift_id" IS NOT NULL',
    );

    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP CONSTRAINT "CK_idempotency_records_scope_type"',
    );
    await queryRunner.query(
      "ALTER TABLE \"idempotency_records\" ADD CONSTRAINT \"CK_idempotency_records_scope_type\" CHECK (\"scope_type\" IN ('table', 'order', 'user', 'shift'))",
    );

    await queryRunner.query(`
      ALTER TABLE "orders" ADD CONSTRAINT "CK_orders_status_payment_v070" CHECK (
        ("status" = 'pending_payment' AND (
          ("payment_method" = 'cash' AND "payment_status" = 'pending_payment')
          OR ("payment_method" = 'qris' AND (
            ("source" = 'customer' AND "payment_status" IN ('pending_proof', 'pending_verification', 'rejected'))
            OR ("source" = 'cashier' AND "payment_status" = 'pending_payment')
          ))
        ))
        OR ("status" IN ('paid', 'processing', 'ready', 'delivered') AND "payment_status" = 'paid')
        OR ("status" = 'expired' AND "payment_status" = 'expired')
        OR ("status" = 'voided' AND "payment_status" = 'voided')
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const used = (await queryRunner.query(
      `SELECT EXISTS (SELECT 1 FROM "cashier_shifts") OR EXISTS (SELECT 1 FROM "orders" WHERE "source" = 'cashier' OR "status" = 'voided') AS "used"`,
    )) as Array<{ used: boolean }>;
    if (used[0]?.used) {
      throw new Error(
        'Cannot roll back cashier operations after v0.7 data exists',
      );
    }

    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_status_payment_v070"',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" DROP CONSTRAINT "CK_idempotency_records_scope_type"',
    );
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ADD CONSTRAINT "CK_idempotency_records_scope_type" CHECK ("scope_type" IN (\'table\', \'order\', \'user\'))',
    );
    await queryRunner.query('DROP INDEX "IX_payments_tenant_shift"');
    await queryRunner.query(
      'ALTER TABLE "payments" DROP CONSTRAINT "FK_payments_shift_id_tenant"',
    );
    await queryRunner.query('ALTER TABLE "payments" DROP COLUMN "shift_id"');
    await queryRunner.query('DROP TABLE "cashier_shifts"');
    await queryRunner.query('DROP INDEX "IX_orders_tenant_source_order"');
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "FK_orders_void_authorized_by_tenant"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "FK_orders_voided_by_tenant"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "FK_orders_source_order_id_tenant"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "FK_orders_created_by_tenant"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_void_metadata"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_source_actor"',
    );
    await queryRunner.query(
      'ALTER TABLE "orders" DROP COLUMN "void_reason", DROP COLUMN "void_authorized_by", DROP COLUMN "voided_by", DROP COLUMN "voided_at", DROP COLUMN "source_order_id", DROP COLUMN "created_by", DROP COLUMN "source"',
    );
    await queryRunner.query('DROP TYPE "order_source"');

    await queryRunner.query(
      'ALTER TYPE "payment_proof_status" RENAME TO "payment_proof_status_v070"',
    );
    await queryRunner.query(
      "CREATE TYPE \"payment_proof_status\" AS ENUM ('pending_verification', 'accepted', 'rejected')",
    );
    await queryRunner.query(
      'ALTER TABLE "payment_proof_attempts" ALTER COLUMN "status" TYPE "payment_proof_status" USING "status"::text::"payment_proof_status"',
    );
    await queryRunner.query('DROP TYPE "payment_proof_status_v070"');

    await queryRunner.query(
      'ALTER TYPE "order_payment_status" RENAME TO "order_payment_status_v070"',
    );
    await queryRunner.query(
      "CREATE TYPE \"order_payment_status\" AS ENUM ('pending_payment', 'pending_proof', 'pending_verification', 'rejected', 'paid', 'expired')",
    );
    await queryRunner.query(
      'ALTER TABLE "orders" ALTER COLUMN "payment_status" TYPE "order_payment_status" USING "payment_status"::text::"order_payment_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "payments" ALTER COLUMN "status" TYPE "order_payment_status" USING "status"::text::"order_payment_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "payment_status_history" ALTER COLUMN "from_status" TYPE "order_payment_status" USING "from_status"::text::"order_payment_status"',
    );
    await queryRunner.query(
      'ALTER TABLE "payment_status_history" ALTER COLUMN "to_status" TYPE "order_payment_status" USING "to_status"::text::"order_payment_status"',
    );
    await queryRunner.query('DROP TYPE "order_payment_status_v070"');

    await queryRunner.query(
      'ALTER TYPE "order_status" RENAME TO "order_status_v070"',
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
    await queryRunner.query('DROP TYPE "order_status_v070"');
    await queryRunner.query(`
      ALTER TABLE "orders" ADD CONSTRAINT "CK_orders_status_payment_v050" CHECK (
        ("status" = 'pending_payment' AND (("payment_method" = 'cash' AND "payment_status" = 'pending_payment') OR ("payment_method" = 'qris' AND "payment_status" IN ('pending_proof', 'pending_verification', 'rejected'))))
        OR ("status" IN ('paid', 'processing', 'ready', 'delivered') AND "payment_status" = 'paid')
        OR ("status" = 'expired' AND "payment_status" = 'expired')
      )
    `);
  }
}
