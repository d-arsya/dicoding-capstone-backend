import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { PaginatedResult } from '../common/api-response.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import { addDays, formatLocalDate } from '../common/local-date.js';
import { complaintNotFound } from './complaint-errors.js';
import type {
  ComplaintCategoryCountsDto,
  ComplaintHistoryItemDto,
  HandledComplaintDto,
} from './complaint-response.dto.js';
import type {
  ComplaintSummaryInput,
  ListComplaintsInput,
  ReportComplaintsInput,
} from './complaint.schemas.js';
import {
  ChatComplaintCategory,
  ChatComplaintStatus,
} from './entities/chat-complaint.entity.js';

/**
 * Asal keluhan dari token sesi chat yang sudah diverifikasi (bukan dari isi permintaan).
 * Didefinisikan di sini agar modul keluhan tidak bergantung balik ke modul chatbot.
 */
export type ComplaintSource = {
  tenantId: string;
  tableId: string;
  sessionId: string;
};

/** Keluhan lebih tua dari ini tidak lagi muncul di layar kasir (tetap ada di riwayat). */
export const ACTIVE_WINDOW_HOURS = 24;
const ACTIVE_LIMIT = 50;
const DEFAULT_RANGE_DAYS = 30;

type Row = {
  id: string;
  tableName: string;
  category: ChatComplaintCategory;
  status: ChatComplaintStatus;
  summary: string;
  handledByName: string | null;
  handledAt: Date | null;
  createdAt: Date;
};

const SELECT_ROW = `
  SELECT c."id", t."name" AS "tableName", c."category", c."status", c."summary",
         u."display_name" AS "handledByName", c."handled_at" AS "handledAt",
         c."created_at" AS "createdAt"
  FROM "chat_complaints" c
  JOIN "restaurant_tables" t ON t."tenant_id" = c."tenant_id" AND t."id" = c."table_id"
  LEFT JOIN "users" u ON u."tenant_id" = c."tenant_id" AND u."id" = c."handled_by"`;

/**
 * Keluhan dari chatbot (rencana-intent.md Fase B). Tenant dan meja selalu dari
 * token sesi atau pengguna yang login, tidak pernah dari isi permintaan.
 */
@Injectable()
export class ComplaintsService {
  private readonly logger = new Logger(ComplaintsService.name);

  constructor(private readonly dataSource: DataSource) {}

  /** Idempoten per (sesi, clientMessageId, urutan): coba ulang tidak menggandakan notifikasi. */
  async report(source: ComplaintSource, input: ReportComplaintsInput) {
    let created = 0;
    for (const [position, complaint] of input.complaints.entries()) {
      const rows = (await this.dataSource.query(
        `INSERT INTO "chat_complaints"
           ("id", "tenant_id", "table_id", "chat_session_id", "client_message_id",
            "position", "category", "summary")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT ON CONSTRAINT "UQ_chat_complaints_message" DO NOTHING
         RETURNING "id"`,
        [
          randomUUID(),
          source.tenantId,
          source.tableId,
          source.sessionId,
          input.clientMessageId,
          position,
          complaint.category,
          complaint.summary,
        ],
      )) as unknown[];
      created += rows.length;
    }
    // Tanpa ringkasan: isi keluhan tidak masuk log.
    this.logger.log({
      msg: 'chat_complaint_reported',
      tenantId: source.tenantId,
      tableId: source.tableId,
      categories: input.complaints.map((complaint) => complaint.category),
      created,
    });
    return { created };
  }

  /** Layar kasir: meja dan kategori saja, tanpa ringkasan. */
  async active(tenantId: string) {
    const rows = (await this.dataSource.query(
      `${SELECT_ROW}
       WHERE c."tenant_id" = $1 AND c."status" = 'baru'
         AND c."created_at" > now() - make_interval(hours => $2)
       ORDER BY c."created_at" DESC, c."id" DESC
       LIMIT ${ACTIVE_LIMIT}`,
      [tenantId, ACTIVE_WINDOW_HOURS],
    )) as Row[];
    return {
      items: rows.map((row) => ({
        id: row.id,
        tableName: row.tableName,
        category: row.category,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** Menandai ditangani; memanggil ulang pada keluhan yang sudah ditangani tidak mengubah apa pun. */
  async handle(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<HandledComplaintDto> {
    await this.dataSource.query(
      `UPDATE "chat_complaints"
       SET "status" = 'ditangani', "handled_by" = $3, "handled_at" = now(), "updated_at" = now()
       WHERE "tenant_id" = $1 AND "id" = $2 AND "status" = 'baru'`,
      [tenantId, id, userId],
    );
    const row = await this.findRow(tenantId, id);
    return {
      id: row.id,
      tableName: row.tableName,
      category: row.category,
      createdAt: row.createdAt.toISOString(),
      status: row.status,
      handledAt: row.handledAt?.toISOString() ?? null,
    };
  }

  /** Riwayat lengkap dengan ringkasan, untuk Owner dan Admin tenant. */
  async history(tenantId: string, input: ListComplaintsInput) {
    const range = await this.range(tenantId, input);
    const filters = [
      'c."tenant_id" = $1',
      `c."created_at" >= (CAST($2 AS date))::timestamp AT TIME ZONE CAST($4 AS text)`,
      `c."created_at" < (CAST($3 AS date) + 1)::timestamp AT TIME ZONE CAST($4 AS text)`,
    ];
    const params: unknown[] = [tenantId, range.from, range.to, range.timezone];
    if (input.category) {
      params.push(input.category);
      filters.push(`c."category" = $${params.length}`);
    }
    if (input.status) {
      params.push(input.status);
      filters.push(`c."status" = $${params.length}`);
    }
    const where = filters.join(' AND ');
    const [{ total }] = (await this.dataSource.query(
      `SELECT count(*)::int AS "total" FROM "chat_complaints" c WHERE ${where}`,
      params,
    )) as [{ total: number }];
    const rows = (await this.dataSource.query(
      `${SELECT_ROW} WHERE ${where}
       ORDER BY c."created_at" DESC, c."id" DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, input.pageSize, (input.page - 1) * input.pageSize],
    )) as Row[];
    return new PaginatedResult(rows.map(toHistoryItem), {
      page: input.page,
      limit: input.pageSize,
      total,
    });
  }

  async summary(tenantId: string, input: ComplaintSummaryInput) {
    const range = await this.range(tenantId, input);
    const rows = (await this.dataSource.query(
      `SELECT "category", count(*)::int AS "total",
              count(*) FILTER (WHERE "status" = 'baru')::int AS "active"
       FROM "chat_complaints"
       WHERE "tenant_id" = $1
         AND "created_at" >= (CAST($2 AS date))::timestamp AT TIME ZONE CAST($4 AS text)
         AND "created_at" < (CAST($3 AS date) + 1)::timestamp AT TIME ZONE CAST($4 AS text)
       GROUP BY 1`,
      [tenantId, range.from, range.to, range.timezone],
    )) as Array<{
      category: ChatComplaintCategory;
      total: number;
      active: number;
    }>;
    const byCategory = Object.fromEntries(
      Object.values(ChatComplaintCategory).map((category) => [category, 0]),
    ) as unknown as ComplaintCategoryCountsDto;
    for (const row of rows) byCategory[row.category] = row.total;
    return {
      ...range,
      total: rows.reduce((sum, row) => sum + row.total, 0),
      active: rows.reduce((sum, row) => sum + row.active, 0),
      byCategory,
    };
  }

  private async findRow(tenantId: string, id: string): Promise<Row> {
    const [row] = (await this.dataSource.query(
      `${SELECT_ROW} WHERE c."tenant_id" = $1 AND c."id" = $2`,
      [tenantId, id],
    )) as Row[];
    if (!row) throw complaintNotFound();
    return row;
  }

  /** Rentang tanggal lokal tenant; bawaan 30 hari terakhir. */
  private async range(
    tenantId: string,
    input: { from?: string | undefined; to?: string | undefined },
  ) {
    const tenant = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: tenantId });
    if (!tenant)
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant tidak ditemukan',
      });
    const today = formatLocalDate(new Date(), tenant.timezone);
    const to = input.to ?? today;
    return {
      from: input.from ?? addDays(to, 1 - DEFAULT_RANGE_DAYS),
      to,
      timezone: tenant.timezone,
    };
  }
}

function toHistoryItem(row: Row): ComplaintHistoryItemDto {
  return {
    id: row.id,
    tableName: row.tableName,
    category: row.category,
    status: row.status,
    summary: row.summary,
    handledByName: row.handledByName,
    handledAt: row.handledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
