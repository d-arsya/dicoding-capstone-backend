import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPlatformTenantManagementIndexes20261113150000 implements MigrationInterface {
  name = 'AddPlatformTenantManagementIndexes20261113150000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_users_tenant_owner" ON "users" ("tenant_id") WHERE "role" = 'owner'`,
    );
    await queryRunner.query(
      'CREATE INDEX "IX_platform_audit_logs_tenant_created" ON "platform_audit_logs" ("target_tenant_id", "created_at" DESC, "id" DESC)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX "IX_platform_audit_logs_tenant_created"',
    );
    await queryRunner.query('DROP INDEX "UQ_users_tenant_owner"');
  }
}
