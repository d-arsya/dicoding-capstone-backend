import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCustomerReviews20261126100000 implements MigrationInterface {
  name = 'CreateCustomerReviews20261126100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "review_sentiment_label" AS ENUM ('positive', 'neutral', 'negative')`,
    );
    await queryRunner.query(
      `CREATE TYPE "review_ai_status" AS ENUM ('pending', 'completed', 'skipped', 'failed')`,
    );
    await queryRunner.query(`
      CREATE TABLE "reviews" (
        "id" uuid NOT NULL,
        "tenant_id" uuid NOT NULL,
        "order_id" uuid NOT NULL,
        "rating" smallint NOT NULL,
        "tags" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "comment" text,
        "ai_sentiment" "review_sentiment_label",
        "ai_prob_positive" numeric(4,3),
        "ai_confidence" numeric(4,3),
        "ai_needs_review" boolean NOT NULL DEFAULT false,
        "ai_model_version" varchar(64),
        "ai_status" "review_ai_status" NOT NULL DEFAULT 'skipped',
        "ai_scored_at" timestamptz,
        "ai_error" varchar(64),
        "manual_sentiment" "review_sentiment_label",
        "manual_labeled_by" uuid,
        "manual_labeled_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_reviews" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_reviews_tenant_order" UNIQUE ("tenant_id", "order_id"),
        CONSTRAINT "CK_reviews_rating" CHECK ("rating" BETWEEN 1 AND 5),
        CONSTRAINT "CK_reviews_tags" CHECK (jsonb_typeof("tags") = 'array'),
        CONSTRAINT "CK_reviews_ai_prob_positive" CHECK ("ai_prob_positive" IS NULL OR ("ai_prob_positive" >= 0 AND "ai_prob_positive" <= 1)),
        CONSTRAINT "CK_reviews_ai_confidence" CHECK ("ai_confidence" IS NULL OR ("ai_confidence" >= 0 AND "ai_confidence" <= 1)),
        CONSTRAINT "FK_reviews_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_reviews_order_tenant" FOREIGN KEY ("tenant_id", "order_id") REFERENCES "orders"("tenant_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "FK_reviews_manual_labeled_by_tenant" FOREIGN KEY ("tenant_id", "manual_labeled_by") REFERENCES "users"("tenant_id", "id") ON DELETE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_reviews_tenant_created" ON "reviews" ("tenant_id", "created_at" DESC, "id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_reviews_tenant_needs_review" ON "reviews" ("tenant_id", "ai_needs_review", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_reviews_tenant_ai_status" ON "reviews" ("tenant_id", "ai_status", "created_at" DESC)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IX_reviews_tenant_ai_status"`);
    await queryRunner.query(`DROP INDEX "IX_reviews_tenant_needs_review"`);
    await queryRunner.query(`DROP INDEX "IX_reviews_tenant_created"`);
    await queryRunner.query(`DROP TABLE "reviews"`);
    await queryRunner.query(`DROP TYPE "review_ai_status"`);
    await queryRunner.query(`DROP TYPE "review_sentiment_label"`);
  }
}
