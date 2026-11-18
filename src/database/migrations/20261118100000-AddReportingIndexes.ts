import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReportingIndexes20261118100000 implements MigrationInterface {
  name = 'AddReportingIndexes20261118100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IX_orders_tenant_paid_at" ON "orders" ("tenant_id", "paid_at") WHERE "payment_status" = 'paid' AND "paid_at" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_cashier_shifts_tenant_closed_at" ON "cashier_shifts" ("tenant_id", "closed_at") WHERE "closed_at" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_purchases_tenant_received_date" ON "purchases" ("tenant_id", "purchased_on") WHERE "status" = 'received'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_stock_opnames_tenant_posted_at" ON "stock_opnames" ("tenant_id", "posted_at") WHERE "status" = 'posted' AND "posted_at" IS NOT NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IX_stock_opnames_tenant_posted_at"');
    await queryRunner.query('DROP INDEX "IX_purchases_tenant_received_date"');
    await queryRunner.query('DROP INDEX "IX_cashier_shifts_tenant_closed_at"');
    await queryRunner.query('DROP INDEX "IX_orders_tenant_paid_at"');
  }
}
