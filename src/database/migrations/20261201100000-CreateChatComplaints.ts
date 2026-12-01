import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Keluhan pelanggan dari chatbot (rencana-intent.md Fase B). Kasir hanya melihat
 * meja + kategori; ringkasan untuk Owner dan Admin tenant.
 */
export class CreateChatComplaints20261201100000 implements MigrationInterface {
  name = 'CreateChatComplaints20261201100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "chat_complaint_category" AS ENUM ('lama', 'salah_pesanan', 'kualitas_makanan', 'pelayanan', 'lainnya')`,
    );
    await queryRunner.query(
      `CREATE TYPE "chat_complaint_status" AS ENUM ('baru', 'ditangani')`,
    );
    await queryRunner.query(`
      CREATE TABLE "chat_complaints" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "table_id" uuid NOT NULL,
        "chat_session_id" uuid NOT NULL,
        "client_message_id" uuid NOT NULL,
        "position" smallint NOT NULL DEFAULT 0,
        "category" "chat_complaint_category" NOT NULL,
        "summary" varchar(140) NOT NULL,
        "status" "chat_complaint_status" NOT NULL DEFAULT 'baru',
        "handled_by" uuid,
        "handled_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_chat_complaints" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_chat_complaints_message" UNIQUE ("tenant_id", "chat_session_id", "client_message_id", "position"),
        CONSTRAINT "CK_chat_complaints_summary" CHECK (char_length(btrim("summary")) BETWEEN 1 AND 140),
        CONSTRAINT "CK_chat_complaints_position" CHECK ("position" BETWEEN 0 AND 2),
        CONSTRAINT "CK_chat_complaints_handled" CHECK (("status" = 'ditangani') = ("handled_at" IS NOT NULL)),
        CONSTRAINT "FK_chat_complaints_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_chat_complaints_table_tenant" FOREIGN KEY ("tenant_id", "table_id") REFERENCES "restaurant_tables"("tenant_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "FK_chat_complaints_handled_by_tenant" FOREIGN KEY ("tenant_id", "handled_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_chat_complaints_tenant_active" ON "chat_complaints" ("tenant_id", "created_at" DESC) WHERE "status" = 'baru'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_chat_complaints_tenant_created" ON "chat_complaints" ("tenant_id", "created_at" DESC, "id")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IX_chat_complaints_tenant_created"`);
    await queryRunner.query(`DROP INDEX "IX_chat_complaints_tenant_active"`);
    await queryRunner.query(`DROP TABLE "chat_complaints"`);
    await queryRunner.query(`DROP TYPE "chat_complaint_status"`);
    await queryRunner.query(`DROP TYPE "chat_complaint_category"`);
  }
}
