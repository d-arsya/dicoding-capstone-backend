import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTenantMidtransAndPayouts20261127100000 implements MigrationInterface {
  name = 'AddTenantMidtransAndPayouts20261127100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tenants"
        ADD "qris_mode" varchar(32) NOT NULL DEFAULT 'manual_proof',
        ADD "midtrans_credential_mode" varchar(32) NOT NULL DEFAULT 'platform',
        ADD "midtrans_server_key" varchar(255),
        ADD "midtrans_client_key" varchar(255),
        ADD "midtrans_is_production" boolean NOT NULL DEFAULT false,
        ADD "qris_mdr_handling" varchar(32) NOT NULL DEFAULT 'absorb'
    `);

    await queryRunner.query(`
      ALTER TABLE "payments"
        ADD "payment_provider" varchar(32) NOT NULL DEFAULT 'manual',
        ADD "provider_transaction_id" varchar(120),
        ADD "provider_qr_url" text,
        ADD "provider_qr_payload" text,
        ADD "provider_status" varchar(50),
        ADD "mdr_fee_amount" bigint NOT NULL DEFAULT 0
    `);

    await queryRunner.query(`
      CREATE INDEX "IX_payments_provider_tx"
        ON "payments" ("tenant_id", "provider_transaction_id")
        WHERE "provider_transaction_id" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE "tenant_payouts" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "transfer_amount" bigint NOT NULL,
        "disbursement_fee" bigint NOT NULL DEFAULT 0,
        "total_deducted" bigint NOT NULL,
        "transfer_date" date NOT NULL,
        "proof_storage_key" varchar(255) NOT NULL,
        "bank_name" varchar(50) NOT NULL,
        "account_number" varchar(50) NOT NULL,
        "account_holder_name" varchar(120) NOT NULL,
        "reference_number" varchar(100),
        "notes" text,
        "created_by" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_tenant_payouts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_tenant_payouts_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IX_tenant_payouts_tenant_date"
        ON "tenant_payouts" ("tenant_id", "transfer_date" DESC, "id")
    `);

    await queryRunner.query(`
      CREATE INDEX "IX_tenant_payouts_tenant_created"
        ON "tenant_payouts" ("tenant_id", "created_at" DESC, "id")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "tenant_payouts"');
    await queryRunner.query('DROP INDEX IF EXISTS "IX_payments_provider_tx"');
    await queryRunner.query(`
      ALTER TABLE "payments"
        DROP COLUMN IF EXISTS "mdr_fee_amount",
        DROP COLUMN IF EXISTS "provider_status",
        DROP COLUMN IF EXISTS "provider_qr_payload",
        DROP COLUMN IF EXISTS "provider_qr_url",
        DROP COLUMN IF EXISTS "provider_transaction_id",
        DROP COLUMN IF EXISTS "payment_provider"
    `);
    await queryRunner.query(`
      ALTER TABLE "tenants"
        DROP COLUMN IF EXISTS "qris_mdr_handling",
        DROP COLUMN IF EXISTS "midtrans_is_production",
        DROP COLUMN IF EXISTS "midtrans_client_key",
        DROP COLUMN IF EXISTS "midtrans_server_key",
        DROP COLUMN IF EXISTS "midtrans_credential_mode",
        DROP COLUMN IF EXISTS "qris_mode"
    `);
  }
}
