import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowShiftIdempotencyRecords20261116150000 implements MigrationInterface {
  name = 'AllowShiftIdempotencyRecords20261116150000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ALTER COLUMN "resource_id" DROP NOT NULL',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const shiftRecords = (await queryRunner.query(
      `SELECT EXISTS (SELECT 1 FROM "idempotency_records" WHERE "resource_id" IS NULL) AS "used"`,
    )) as Array<{ used: boolean }>;
    if (shiftRecords[0]?.used) {
      throw new Error(
        'Cannot restore order-only idempotency after shift records exist',
      );
    }
    await queryRunner.query(
      'ALTER TABLE "idempotency_records" ALTER COLUMN "resource_id" SET NOT NULL',
    );
  }
}
