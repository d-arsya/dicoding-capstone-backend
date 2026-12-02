import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pengaturan rekomendasi menu (rencana-rekomendasi.md Fase R1): peran kategori,
 * menu Andalan, dan pendamping pilihan pemilik. Tabel terpisah dari katalog agar
 * modul katalog tidak berubah; semua relasi dikunci tenant lewat FK komposit.
 */
export class CreateRecommendationSettings20261202100000 implements MigrationInterface {
  name = 'CreateRecommendationSettings20261202100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "recommendation_role" AS ENUM ('utama', 'minuman', 'pendamping', 'sambal', 'penutup', 'paket', 'lainnya')`,
    );
    await queryRunner.query(`
      CREATE TABLE "recommendation_category_roles" (
        "tenant_id" uuid NOT NULL,
        "category_id" uuid NOT NULL,
        "role" "recommendation_role" NOT NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_recommendation_category_roles" PRIMARY KEY ("tenant_id", "category_id"),
        CONSTRAINT "FK_recommendation_category_roles_category" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "categories"("tenant_id", "id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "recommendation_featured_items" (
        "tenant_id" uuid NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_recommendation_featured_items" PRIMARY KEY ("tenant_id", "menu_item_id"),
        CONSTRAINT "FK_recommendation_featured_items_menu" FOREIGN KEY ("tenant_id", "menu_item_id") REFERENCES "menu_items"("tenant_id", "id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "recommendation_companions" (
        "tenant_id" uuid NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "companion_menu_item_id" uuid NOT NULL,
        "position" smallint NOT NULL,
        CONSTRAINT "PK_recommendation_companions" PRIMARY KEY ("tenant_id", "menu_item_id", "companion_menu_item_id"),
        CONSTRAINT "UQ_recommendation_companions_position" UNIQUE ("tenant_id", "menu_item_id", "position"),
        CONSTRAINT "CK_recommendation_companions_not_self" CHECK ("menu_item_id" <> "companion_menu_item_id"),
        CONSTRAINT "CK_recommendation_companions_position" CHECK ("position" BETWEEN 1 AND 5),
        CONSTRAINT "FK_recommendation_companions_menu" FOREIGN KEY ("tenant_id", "menu_item_id") REFERENCES "menu_items"("tenant_id", "id") ON DELETE CASCADE,
        CONSTRAINT "FK_recommendation_companions_companion" FOREIGN KEY ("tenant_id", "companion_menu_item_id") REFERENCES "menu_items"("tenant_id", "id") ON DELETE CASCADE
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "recommendation_companions"`);
    await queryRunner.query(`DROP TABLE "recommendation_featured_items"`);
    await queryRunner.query(`DROP TABLE "recommendation_category_roles"`);
    await queryRunner.query(`DROP TYPE "recommendation_role"`);
  }
}
