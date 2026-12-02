import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pengukuran rekomendasi (rencana-rekomendasi.md Fase R3-R4): setiap daftar yang
 * dilayani, event pelanggan, dan atribusi ke baris pesanan serta sesi holdout.
 */
export class CreateRecommendationTracking20261202110000 implements MigrationInterface {
  name = 'CreateRecommendationTracking20261202110000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "recommendation_requests" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "surface" varchar(20) NOT NULL,
        "session_key" varchar(64),
        "holdout" boolean NOT NULL,
        "fallback" boolean NOT NULL DEFAULT false,
        "meal_time" varchar(8) NOT NULL,
        "items" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_recommendation_requests" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_recommendation_requests_tenant_id" UNIQUE ("tenant_id", "id"),
        CONSTRAINT "CK_recommendation_requests_surface" CHECK ("surface" IN ('keranjang', 'menu', 'chat', 'chat_tambahan', 'kasir')),
        CONSTRAINT "CK_recommendation_requests_items" CHECK (jsonb_typeof("items") = 'array'),
        CONSTRAINT "FK_recommendation_requests_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_recommendation_requests_tenant_created" ON "recommendation_requests" ("tenant_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE TYPE "recommendation_event_type" AS ENUM ('tampil', 'klik', 'tambah')`,
    );
    await queryRunner.query(`
      CREATE TABLE "recommendation_events" (
        "tenant_id" uuid NOT NULL,
        "request_id" uuid NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "type" "recommendation_event_type" NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_recommendation_events" PRIMARY KEY ("tenant_id", "request_id", "menu_item_id", "type"),
        CONSTRAINT "FK_recommendation_events_request" FOREIGN KEY ("tenant_id", "request_id") REFERENCES "recommendation_requests"("tenant_id", "id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_recommendation_events_tenant_created" ON "recommendation_events" ("tenant_id", "created_at")`,
    );
    // Tanpa FK: permintaan rekomendasi dihapus setelah 90 hari, baris pesanan tetap.
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD "recommendation_request_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "recommendation_session" varchar(64)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" DROP COLUMN "recommendation_session"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP COLUMN "recommendation_request_id"`,
    );
    await queryRunner.query(`DROP TABLE "recommendation_events"`);
    await queryRunner.query(`DROP TYPE "recommendation_event_type"`);
    await queryRunner.query(`DROP TABLE "recommendation_requests"`);
  }
}
