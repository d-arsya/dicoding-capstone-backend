import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateStockOpname20261117100000 implements MigrationInterface {
  name = 'CreateStockOpname20261117100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "stock_opname_status" AS ENUM ('counting', 'posted', 'cancelled')`,
    );
    await queryRunner.query(
      `CREATE TYPE "stock_opname_scope" AS ENUM ('full', 'selected')`,
    );
    await queryRunner.query(
      `CREATE TYPE "stock_opname_reason" AS ENUM ('damaged', 'shrinkage', 'spilled', 'expired', 'count_correction')`,
    );
    await queryRunner.query(`
      CREATE TABLE "stock_opnames" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "status" "stock_opname_status" NOT NULL,
        "scope" "stock_opname_scope" NOT NULL,
        "revision" integer NOT NULL DEFAULT 0,
        "started_by" uuid NOT NULL,
        "started_at" timestamptz NOT NULL,
        "posted_by" uuid,
        "posted_at" timestamptz,
        "cancelled_by" uuid,
        "cancelled_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_stock_opnames_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_stock_opnames_tenant_id" UNIQUE ("tenant_id", "id"),
        CONSTRAINT "FK_stock_opnames_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_opnames_started_by_tenant" FOREIGN KEY ("tenant_id", "started_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION,
        CONSTRAINT "FK_stock_opnames_posted_by_tenant" FOREIGN KEY ("tenant_id", "posted_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION,
        CONSTRAINT "FK_stock_opnames_cancelled_by_tenant" FOREIGN KEY ("tenant_id", "cancelled_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION,
        CONSTRAINT "CK_stock_opnames_revision" CHECK ("revision" >= 0),
        CONSTRAINT "CK_stock_opnames_terminal" CHECK (
          ("status" = 'counting' AND "posted_by" IS NULL AND "posted_at" IS NULL AND "cancelled_by" IS NULL AND "cancelled_at" IS NULL)
          OR ("status" = 'posted' AND "posted_by" IS NOT NULL AND "posted_at" IS NOT NULL AND "cancelled_by" IS NULL AND "cancelled_at" IS NULL)
          OR ("status" = 'cancelled' AND "posted_by" IS NULL AND "posted_at" IS NULL AND "cancelled_by" IS NOT NULL AND "cancelled_at" IS NOT NULL)
        )
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_stock_opnames_tenant_active" ON "stock_opnames" ("tenant_id") WHERE "status" = 'counting'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_stock_opnames_tenant_started" ON "stock_opnames" ("tenant_id", "started_at" DESC, "id" DESC)`,
    );

    await queryRunner.query(`
      CREATE TABLE "stock_opname_lines" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "stock_opname_id" uuid NOT NULL,
        "ingredient_id" uuid NOT NULL,
        "ingredient_name_snapshot" varchar(160) NOT NULL,
        "base_unit_snapshot" "ingredient_base_unit" NOT NULL,
        "requires_expiry_snapshot" boolean NOT NULL,
        "initial_valid_quantity" bigint NOT NULL,
        "initial_expired_quantity" bigint NOT NULL,
        "counted_against_quantity" bigint,
        "counted_quantity" bigint,
        "variance" bigint,
        "reason" "stock_opname_reason",
        "note" varchar(500),
        "gain_total_cost" bigint,
        "gain_expires_on" date,
        "cost_delta" bigint,
        "counted_at" timestamptz,
        CONSTRAINT "PK_stock_opname_lines_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_stock_opname_lines_tenant_id" UNIQUE ("tenant_id", "id"),
        CONSTRAINT "UQ_stock_opname_lines_ingredient" UNIQUE ("tenant_id", "stock_opname_id", "ingredient_id"),
        CONSTRAINT "FK_stock_opname_lines_opname_tenant" FOREIGN KEY ("tenant_id", "stock_opname_id") REFERENCES "stock_opnames"("tenant_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "FK_stock_opname_lines_ingredient_tenant" FOREIGN KEY ("tenant_id", "ingredient_id") REFERENCES "ingredients"("tenant_id", "id") ON DELETE NO ACTION,
        CONSTRAINT "CK_stock_opname_lines_initial" CHECK ("initial_valid_quantity" >= 0 AND "initial_expired_quantity" >= 0),
        CONSTRAINT "CK_stock_opname_lines_count" CHECK (
          ("counted_quantity" IS NULL AND "counted_against_quantity" IS NULL AND "variance" IS NULL AND "counted_at" IS NULL)
          OR ("counted_quantity" >= 0 AND "counted_against_quantity" >= 0 AND "variance" = "counted_quantity" - "counted_against_quantity" AND "counted_at" IS NOT NULL)
        ),
        CONSTRAINT "CK_stock_opname_lines_gain_cost" CHECK ("gain_total_cost" IS NULL OR "gain_total_cost" > 0)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_stock_opname_lines_opname" ON "stock_opname_lines" ("tenant_id", "stock_opname_id", "ingredient_name_snapshot", "id")`,
    );

    await queryRunner.query(
      `ALTER TABLE "stock_batches" DROP CONSTRAINT "FK_stock_batches_purchase_item_id_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" ALTER COLUMN "purchase_item_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" ADD COLUMN "stock_opname_line_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" ADD CONSTRAINT "UQ_stock_batches_opname_line" UNIQUE ("stock_opname_line_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" ADD CONSTRAINT "FK_stock_batches_purchase_item_id_tenant" FOREIGN KEY ("tenant_id", "purchase_item_id") REFERENCES "purchase_items"("tenant_id", "id") ON DELETE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" ADD CONSTRAINT "FK_stock_batches_opname_line_tenant" FOREIGN KEY ("tenant_id", "stock_opname_line_id") REFERENCES "stock_opname_lines"("tenant_id", "id") ON DELETE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" ADD CONSTRAINT "CK_stock_batches_source" CHECK (("purchase_item_id" IS NOT NULL)::integer + ("stock_opname_line_id" IS NOT NULL)::integer = 1)`,
    );

    await queryRunner.query(
      `ALTER TABLE "inventory_shortages" ADD COLUMN "resolved_by_opname_line_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_shortages" ADD CONSTRAINT "FK_inventory_shortages_opname_line_tenant" FOREIGN KEY ("tenant_id", "resolved_by_opname_line_id") REFERENCES "stock_opname_lines"("tenant_id", "id") ON DELETE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_shortages" ADD CONSTRAINT "CK_inventory_shortages_resolution" CHECK ("resolved_by_opname_line_id" IS NULL OR "resolved_at" IS NOT NULL)`,
    );

    await queryRunner.query(
      `ALTER TABLE "idempotency_records" DROP CONSTRAINT "CK_idempotency_records_scope_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "idempotency_records" ADD CONSTRAINT "CK_idempotency_records_scope_type" CHECK ("scope_type" IN ('table', 'order', 'user', 'shift', 'stock_opname'))`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const used = (await queryRunner.query(
      `SELECT EXISTS (SELECT 1 FROM "stock_opnames" WHERE "status" = 'posted') OR EXISTS (SELECT 1 FROM "stock_batches" WHERE "stock_opname_line_id" IS NOT NULL) AS "used"`,
    )) as Array<{ used: boolean }>;
    if (used[0]?.used)
      throw new Error('Cannot roll back stock opname after adjustments exist');

    await queryRunner.query(
      `ALTER TABLE "idempotency_records" DROP CONSTRAINT "CK_idempotency_records_scope_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "idempotency_records" ADD CONSTRAINT "CK_idempotency_records_scope_type" CHECK ("scope_type" IN ('table', 'order', 'user', 'shift'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_shortages" DROP CONSTRAINT "CK_inventory_shortages_resolution"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_shortages" DROP CONSTRAINT "FK_inventory_shortages_opname_line_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_shortages" DROP COLUMN "resolved_by_opname_line_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" DROP CONSTRAINT "CK_stock_batches_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" DROP CONSTRAINT "FK_stock_batches_opname_line_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" DROP CONSTRAINT "FK_stock_batches_purchase_item_id_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" DROP CONSTRAINT "UQ_stock_batches_opname_line"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" DROP COLUMN "stock_opname_line_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" ALTER COLUMN "purchase_item_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_batches" ADD CONSTRAINT "FK_stock_batches_purchase_item_id_tenant" FOREIGN KEY ("tenant_id", "purchase_item_id") REFERENCES "purchase_items"("tenant_id", "id") ON DELETE NO ACTION`,
    );
    await queryRunner.query(`DROP TABLE "stock_opname_lines"`);
    await queryRunner.query(`DROP TABLE "stock_opnames"`);
    await queryRunner.query(`DROP TYPE "stock_opname_reason"`);
    await queryRunner.query(`DROP TYPE "stock_opname_scope"`);
    await queryRunner.query(`DROP TYPE "stock_opname_status"`);
  }
}
