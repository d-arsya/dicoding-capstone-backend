import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowCustomerQrisPendingPayment20261127133000 implements MigrationInterface {
  name = 'AllowCustomerQrisPendingPayment20261127133000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_status_payment_v070"',
    );

    await queryRunner.query(`
      ALTER TABLE "orders" ADD CONSTRAINT "CK_orders_status_payment_v080" CHECK (
        ("status" = 'pending_payment' AND (
          ("payment_method" = 'cash' AND "payment_status" = 'pending_payment')
          OR ("payment_method" = 'qris' AND (
            ("source" = 'customer' AND "payment_status" IN ('pending_payment', 'pending_proof', 'pending_verification', 'rejected'))
            OR ("source" = 'cashier' AND "payment_status" = 'pending_payment')
          ))
        ))
        OR ("status" IN ('paid', 'processing', 'ready', 'delivered') AND "payment_status" = 'paid')
        OR ("status" = 'expired' AND "payment_status" = 'expired')
        OR ("status" = 'voided' AND "payment_status" = 'voided')
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "orders" DROP CONSTRAINT "CK_orders_status_payment_v080"',
    );

    await queryRunner.query(`
      ALTER TABLE "orders" ADD CONSTRAINT "CK_orders_status_payment_v070" CHECK (
        ("status" = 'pending_payment' AND (
          ("payment_method" = 'cash' AND "payment_status" = 'pending_payment')
          OR ("payment_method" = 'qris' AND (
            ("source" = 'customer' AND "payment_status" IN ('pending_proof', 'pending_verification', 'rejected'))
            OR ("source" = 'cashier' AND "payment_status" = 'pending_payment')
          ))
        ))
        OR ("status" IN ('paid', 'processing', 'ready', 'delivered') AND "payment_status" = 'paid')
        OR ("status" = 'expired' AND "payment_status" = 'expired')
        OR ("status" = 'voided' AND "payment_status" = 'voided')
      )
    `);
  }
}
