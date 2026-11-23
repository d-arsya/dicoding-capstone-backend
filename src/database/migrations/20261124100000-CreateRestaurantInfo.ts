import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRestaurantInfo20261124100000 implements MigrationInterface {
  name = 'CreateRestaurantInfo20261124100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "restaurant_halal_status" AS ENUM ('yes', 'no', 'unknown')`,
    );
    // Satu baris per tenant; isi JSONB divalidasi Zod (kontrak-chatbot.md 3.4).
    await queryRunner.query(`
      CREATE TABLE "restaurant_info" (
        "tenant_id" uuid NOT NULL,
        "weekly_hours" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "closures" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "wifi_ssid" varchar(64),
        "wifi_password" varchar(64),
        "wifi_password_hidden" boolean NOT NULL DEFAULT false,
        "reservation_accepted" boolean,
        "reservation_contact" varchar(40),
        "reservation_note" varchar(300) NOT NULL DEFAULT '',
        "halal_status" "restaurant_halal_status" NOT NULL DEFAULT 'unknown',
        "takeaway_available" boolean,
        "outside_food_allowed" boolean,
        "policy_note" varchar(300) NOT NULL DEFAULT '',
        "facilities" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "facility_note" varchar(200) NOT NULL DEFAULT '',
        "updated_by" uuid,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_restaurant_info_tenant" PRIMARY KEY ("tenant_id"),
        CONSTRAINT "CK_restaurant_info_weekly_hours" CHECK (jsonb_typeof("weekly_hours") = 'object'),
        CONSTRAINT "CK_restaurant_info_closures" CHECK (jsonb_typeof("closures") = 'array'),
        CONSTRAINT "CK_restaurant_info_facilities" CHECK (jsonb_typeof("facilities") = 'array'),
        CONSTRAINT "FK_restaurant_info_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_restaurant_info_updated_by_tenant" FOREIGN KEY ("tenant_id", "updated_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "restaurant_info"`);
    await queryRunner.query(`DROP TYPE "restaurant_halal_status"`);
  }
}
