import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ROLES_KEY } from '../src/auth/auth.decorators.js';
import { UserRole } from '../src/auth/auth.types.js';
import type { ChatSession } from '../src/chatbot/chatbot.types.js';
import {
  cleanSummary,
  listComplaintsSchema,
  reportComplaintsSchema,
} from '../src/complaints/complaint.schemas.js';
import {
  CashierComplaintsController,
  ComplaintsController,
} from '../src/complaints/complaints.controller.js';
import { ComplaintsService } from '../src/complaints/complaints.service.js';
import {
  ChatComplaintCategory,
  ChatComplaintStatus,
} from '../src/complaints/entities/chat-complaint.entity.js';
import { RestaurantConfigEntity } from '../src/restaurant/entities/restaurant-config.entity.js';
import {
  chatComplaintsMigrations,
  createMigrationTestDataSource,
} from './fixtures/migration-test-data-source.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
// Tenant bawaan yang dibuat migrasi SaaS.
const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

describe('complaint access', () => {
  it('keeps summaries for Owner and tenant Admin only', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ComplaintsController)).toEqual([
      UserRole.OWNER,
      UserRole.ADMIN,
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, CashierComplaintsController)).toEqual(
      [UserRole.CASHIER, UserRole.OWNER, UserRole.ADMIN],
    );
  });
});

describe('complaint schemas', () => {
  it('masks phone numbers, collapses whitespace, and caps the summary', () => {
    expect(cleanSummary('  telp   081234567890  lama ')).toBe(
      'telp 081**** lama',
    );
    expect(cleanSummary('x'.repeat(200))).toHaveLength(140);
  });

  it('accepts at most three known complaints per message', () => {
    const clientMessageId = randomUUID();
    const one = { category: 'lama', summary: 'Pesanan belum datang' };
    expect(
      reportComplaintsSchema.safeParse({ clientMessageId, complaints: [one] })
        .success,
    ).toBe(true);
    for (const complaints of [
      [],
      [one, one, one, one],
      [{ category: 'kompensasi', summary: 'x' }],
      [{ category: 'lama', summary: '   ' }],
    ])
      expect(
        reportComplaintsSchema.safeParse({ clientMessageId, complaints })
          .success,
      ).toBe(false);
  });

  it('rejects an inverted date range', () => {
    expect(
      listComplaintsSchema.safeParse({ from: '2026-12-02', to: '2026-12-01' })
        .success,
    ).toBe(false);
  });
});

describe.skipIf(!databaseUrl)('complaints service (Postgres)', () => {
  it('stores idempotently, hides summaries from the cashier list, and isolates tenants', async () => {
    const dataSource = await createMigrationTestDataSource(
      databaseUrl!,
      chatComplaintsMigrations,
      [RestaurantConfigEntity],
    );
    try {
      await dataSource.runMigrations();
      const tableId = randomUUID();
      const userId = randomUUID();
      const otherTenantId = randomUUID();
      const otherTableId = randomUUID();
      await dataSource.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role, status, password_hash, pin_hash, must_change_password) VALUES ($1, $2, 'kasir@complaint.test', 'Kasir Uji', 'cashier', 'active', 'hash', 'hash', false)`,
        [userId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active) VALUES ($1, $2, 'K-07', 'Meja 07', 'complaint-table-token', 0, true)`,
        [tableId, tenantId],
      );
      await dataSource.query(
        `INSERT INTO tenants (id, name, slug, hostname, status, city, timezone, qr_base_url, order_expiry_minutes) VALUES ($1, 'Tenant Lain', 'tenant-lain', 'tenant-lain.tumbass.test', 'active', 'Jakarta', 'Asia/Jakarta', 'https://tenant-lain.tumbass.test/menu', 15)`,
        [otherTenantId],
      );
      await dataSource.query(
        `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active) VALUES ($1, $2, 'L-01', 'Meja Lain', 'other-complaint-token', 0, true)`,
        [otherTableId, otherTenantId],
      );

      const service = new ComplaintsService(dataSource);
      const session = {
        sessionId: randomUUID(),
        tenant: { id: tenantId },
        table: { id: tableId },
      } as ChatSession;
      const input = {
        clientMessageId: randomUUID(),
        complaints: [
          {
            category: ChatComplaintCategory.LAMA,
            summary: 'Pesanan belum datang 40 menit',
          },
        ],
      };
      expect(await service.report(session, input)).toEqual({ created: 1 });
      // Coba ulang dari layanan AI tidak menggandakan notifikasi.
      expect(await service.report(session, input)).toEqual({ created: 0 });
      await service.report(
        {
          sessionId: randomUUID(),
          tenant: { id: otherTenantId },
          table: { id: otherTableId },
        } as ChatSession,
        { clientMessageId: randomUUID(), complaints: input.complaints },
      );

      const active = await service.active(tenantId);
      expect(active.items).toHaveLength(1);
      expect(active.items[0]).toEqual({
        id: expect.any(String),
        tableName: 'Meja 07',
        category: 'lama',
        createdAt: expect.any(String),
      });
      expect(JSON.stringify(active)).not.toContain('belum datang');

      const id = active.items[0]!.id;
      // Tenant lain tidak bisa menandai keluhan tenant ini.
      await expect(
        service.handle(otherTenantId, userId, id),
      ).rejects.toMatchObject({ response: { code: 'COMPLAINT_NOT_FOUND' } });
      const handled = await service.handle(tenantId, userId, id);
      expect(handled.status).toBe('ditangani');
      expect((await service.active(tenantId)).items).toEqual([]);
      // Menandai ulang tidak mengubah waktu ditangani.
      expect((await service.handle(tenantId, userId, id)).handledAt).toBe(
        handled.handledAt,
      );

      const history = await service.history(tenantId, {
        page: 1,
        pageSize: 20,
      });
      expect(history.data).toEqual([
        expect.objectContaining({
          summary: 'Pesanan belum datang 40 menit',
          handledByName: 'Kasir Uji',
          tableName: 'Meja 07',
        }),
      ]);
      expect(
        (
          await service.history(tenantId, {
            page: 1,
            pageSize: 20,
            status: ChatComplaintStatus.BARU,
          })
        ).data,
      ).toEqual([]);

      const summary = await service.summary(tenantId, {});
      expect(summary).toMatchObject({ total: 1, active: 0 });
      expect(summary.byCategory).toMatchObject({ lama: 1, pelayanan: 0 });

      await dataSource.undoLastMigration();
      const tables = (await dataSource.query(
        `SELECT to_regclass('chat_complaints') AS "table"`,
      )) as Array<{ table: string | null }>;
      expect(tables[0]?.table).toBeNull();
    } finally {
      await dataSource.destroy();
    }
  });
});
