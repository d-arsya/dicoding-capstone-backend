import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRestaurantMasterData20261110150000 implements MigrationInterface {
  name = 'CreateRestaurantMasterData20261110150000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "restaurant_config" (
        "id" uuid NOT NULL,
        "singleton_key" smallint NOT NULL DEFAULT 1,
        "name" varchar(120) NOT NULL,
        "city" varchar(120) NOT NULL,
        "timezone" varchar(64) NOT NULL,
        "qr_base_url" varchar(500) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_restaurant_config_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_restaurant_config_singleton" CHECK ("singleton_key" = 1),
        CONSTRAINT "UQ_restaurant_config_singleton" UNIQUE ("singleton_key")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "tax_rates" (
        "id" uuid NOT NULL,
        "rate_bps" integer NOT NULL,
        "effective_from" timestamptz NOT NULL,
        "cancelled_at" timestamptz,
        "created_by" uuid,
        "cancelled_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_tax_rates_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_tax_rates_bps" CHECK ("rate_bps" BETWEEN 0 AND 10000),
        CONSTRAINT "UQ_tax_rates_effective_from" UNIQUE ("effective_from"),
        CONSTRAINT "FK_tax_rates_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_tax_rates_cancelled_by" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "categories" (
        "id" uuid NOT NULL,
        "name" varchar(120) NOT NULL,
        "description" varchar(500),
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_categories_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_categories_sort_order" CHECK ("sort_order" >= 0)
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_categories_name_lower" ON "categories" (LOWER("name"))`,
    );

    await queryRunner.query(`
      CREATE TABLE "menu_items" (
        "id" uuid NOT NULL,
        "category_id" uuid NOT NULL,
        "name" varchar(160) NOT NULL,
        "description" varchar(1000),
        "price" bigint NOT NULL,
        "image_storage_key" varchar(500),
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "is_available" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_menu_items_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_menu_items_price" CHECK ("price" >= 0),
        CONSTRAINT "CK_menu_items_sort_order" CHECK ("sort_order" >= 0),
        CONSTRAINT "FK_menu_items_category" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT,
        CONSTRAINT "UQ_menu_items_image_storage_key" UNIQUE ("image_storage_key")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_menu_items_category_status" ON "menu_items" ("category_id", "is_active", "is_available", "sort_order")`,
    );

    await queryRunner.query(`
      CREATE TABLE "menu_option_groups" (
        "id" uuid NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "name" varchar(120) NOT NULL,
        "min_selections" integer NOT NULL DEFAULT 0,
        "max_selections" integer NOT NULL DEFAULT 1,
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_menu_option_groups_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_menu_option_groups_min" CHECK ("min_selections" >= 0),
        CONSTRAINT "CK_menu_option_groups_max" CHECK ("max_selections" >= 1),
        CONSTRAINT "CK_menu_option_groups_range" CHECK ("min_selections" <= "max_selections"),
        CONSTRAINT "CK_menu_option_groups_sort_order" CHECK ("sort_order" >= 0),
        CONSTRAINT "FK_menu_option_groups_menu_item" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_menu_option_groups_name" ON "menu_option_groups" ("menu_item_id", LOWER("name"))`,
    );

    await queryRunner.query(`
      CREATE TABLE "menu_option_choices" (
        "id" uuid NOT NULL,
        "group_id" uuid NOT NULL,
        "name" varchar(120) NOT NULL,
        "price_delta" bigint NOT NULL DEFAULT 0,
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_menu_option_choices_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_menu_option_choices_price_delta" CHECK ("price_delta" >= 0),
        CONSTRAINT "CK_menu_option_choices_sort_order" CHECK ("sort_order" >= 0),
        CONSTRAINT "FK_menu_option_choices_group" FOREIGN KEY ("group_id") REFERENCES "menu_option_groups"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_menu_option_choices_name" ON "menu_option_choices" ("group_id", LOWER("name"))`,
    );

    await queryRunner.query(`
      CREATE TABLE "restaurant_tables" (
        "id" uuid NOT NULL,
        "code" varchar(40) NOT NULL,
        "name" varchar(120) NOT NULL,
        "qr_token" varchar(128) NOT NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_restaurant_tables_id" PRIMARY KEY ("id"),
        CONSTRAINT "CK_restaurant_tables_sort_order" CHECK ("sort_order" >= 0),
        CONSTRAINT "UQ_restaurant_tables_code" UNIQUE ("code"),
        CONSTRAINT "UQ_restaurant_tables_qr_token" UNIQUE ("qr_token")
      )
    `);

    await queryRunner.query(`
      INSERT INTO "restaurant_config" (
        "id", "singleton_key", "name", "city", "timezone", "qr_base_url"
      ) VALUES (
        '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001', 1,
        'Banyu Bening Resto', 'Salatiga', 'Asia/Jakarta',
        'https://banyubening.vercel.app/menu'
      ) ON CONFLICT ("singleton_key") DO NOTHING
    `);
    await queryRunner.query(`
      INSERT INTO "tax_rates" (
        "id", "rate_bps", "effective_from"
      ) VALUES (
        '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db002',
        1100, '2026-11-10T00:00:00+07:00'
      ) ON CONFLICT ("effective_from") DO NOTHING
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "restaurant_tables"');
    await queryRunner.query('DROP INDEX "UQ_menu_option_choices_name"');
    await queryRunner.query('DROP TABLE "menu_option_choices"');
    await queryRunner.query('DROP INDEX "UQ_menu_option_groups_name"');
    await queryRunner.query('DROP TABLE "menu_option_groups"');
    await queryRunner.query('DROP INDEX "IX_menu_items_category_status"');
    await queryRunner.query('DROP TABLE "menu_items"');
    await queryRunner.query('DROP INDEX "UQ_categories_name_lower"');
    await queryRunner.query('DROP TABLE "categories"');
    await queryRunner.query('DROP TABLE "tax_rates"');
    await queryRunner.query('DROP TABLE "restaurant_config"');
  }
}
