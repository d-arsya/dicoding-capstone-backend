import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPaymentMdrSnapshots20261127150000 implements MigrationInterface {
  name = 'AddPaymentMdrSnapshots20261127150000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payments"
        RENAME COLUMN "mdr_fee_amount" TO "customer_fee_amount"
    `);
    await queryRunner.query(`
      ALTER TABLE "payments"
        ADD "mdr_rate_bps" integer NOT NULL DEFAULT 0,
        ADD "mdr_handling" varchar(32) NOT NULL DEFAULT 'absorb',
        ADD "charged_amount" bigint,
        ADD "provider_mdr_amount" bigint NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      UPDATE "payments"
      SET
        "mdr_rate_bps" = CASE
          WHEN "payment_provider" = 'midtrans' THEN 70
          ELSE 0
        END,
        "mdr_handling" = CASE
          WHEN "payment_provider" = 'midtrans'
            AND "customer_fee_amount" > 0
          THEN 'pass_to_customer'
          ELSE 'absorb'
        END,
        "charged_amount" = "amount" + "customer_fee_amount",
        "provider_mdr_amount" = CASE
          WHEN "payment_provider" = 'midtrans'
          THEN (("amount" + "customer_fee_amount") * 70 + 5000) / 10000
          ELSE 0
        END
    `);
    await queryRunner.query(`
      ALTER TABLE "payments"
        ALTER COLUMN "charged_amount" SET NOT NULL,
        ADD CONSTRAINT "CK_payments_mdr_snapshots" CHECK (
          "mdr_rate_bps" BETWEEN 0 AND 10000
          AND "mdr_handling" IN ('absorb', 'pass_to_customer')
          AND "amount" >= 0
          AND "charged_amount" >= 0
          AND "customer_fee_amount" >= 0
          AND "provider_mdr_amount" >= 0
          AND "charged_amount" = "amount" + "customer_fee_amount"
          AND ("mdr_handling" = 'pass_to_customer' OR "customer_fee_amount" = 0)
        )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "CK_payments_mdr_snapshots"',
    );
    await queryRunner.query(`
      ALTER TABLE "payments"
        DROP COLUMN IF EXISTS "provider_mdr_amount",
        DROP COLUMN IF EXISTS "charged_amount",
        DROP COLUMN IF EXISTS "mdr_handling",
        DROP COLUMN IF EXISTS "mdr_rate_bps"
    `);
    await queryRunner.query(`
      ALTER TABLE "payments"
        RENAME COLUMN "customer_fee_amount" TO "mdr_fee_amount"
    `);
  }
}
