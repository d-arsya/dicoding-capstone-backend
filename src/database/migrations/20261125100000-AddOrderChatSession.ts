import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOrderChatSession20261125100000 implements MigrationInterface {
  name = 'AddOrderChatSession20261125100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Tanpa foreign key: sesi chat ada di skema `chatbot` dan dihapus setelah 30 hari.
    await queryRunner.query(`ALTER TABLE "orders" ADD "chat_session_id" uuid`);
    await queryRunner.query(
      `CREATE INDEX "IX_orders_tenant_chat_session" ON "orders" ("tenant_id", "chat_session_id") WHERE "chat_session_id" IS NOT NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IX_orders_tenant_chat_session"`);
    await queryRunner.query(
      `ALTER TABLE "orders" DROP COLUMN "chat_session_id"`,
    );
  }
}
