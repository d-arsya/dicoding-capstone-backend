import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTenantChatbotSettings20261116120000 implements MigrationInterface {
  name = 'AddTenantChatbotSettings20261116120000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tenants"
        ADD "chatbot_enabled" boolean NOT NULL DEFAULT false,
        ADD "chatbot_knowledge" text NOT NULL DEFAULT '',
        ADD CONSTRAINT "CK_tenants_chatbot_knowledge_length"
          CHECK (char_length("chatbot_knowledge") <= 4000)
    `);
    // Menu terlaris membaca order 30 hari terakhir per tenant.
    await queryRunner.query(
      'CREATE INDEX "IX_orders_tenant_created" ON "orders" ("tenant_id", "created_at")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IX_orders_tenant_created"');
    await queryRunner.query(`
      ALTER TABLE "tenants"
        DROP CONSTRAINT "CK_tenants_chatbot_knowledge_length",
        DROP COLUMN "chatbot_knowledge",
        DROP COLUMN "chatbot_enabled"
    `);
  }
}
