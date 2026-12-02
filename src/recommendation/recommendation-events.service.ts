import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import type { RecommendationEventsInput } from './recommendation.schemas.js';

/** Data pengukuran disimpan 90 hari (rencana-rekomendasi.md Fase R4). */
export const RECOMMENDATION_RETENTION_DAYS = 90;

@Injectable()
export class RecommendationEventsService {
  private readonly logger = new Logger(RecommendationEventsService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Event pelanggan untuk daftar yang benar-benar dilayani ke tenant ini; event untuk
   * daftar atau menu lain diabaikan diam-diam, dan event yang sama hanya dicatat sekali.
   */
  async record(tenantId: string, input: RecommendationEventsInput) {
    const requestIds = [
      ...new Set(input.events.map((event) => event.requestId)),
    ];
    const rows = (await this.dataSource.query(
      `SELECT "id", "items" FROM "recommendation_requests"
       WHERE "tenant_id" = $1 AND "id" = ANY($2::uuid[])`,
      [tenantId, requestIds],
    )) as Array<{ id: string; items: Array<{ menuItemId: string }> }>;
    const offered = new Map(
      rows.map((row) => [
        row.id,
        new Set(row.items.map((item) => item.menuItemId)),
      ]),
    );
    const valid = input.events.filter((event) =>
      offered.get(event.requestId)?.has(event.menuItemId),
    );
    let recorded = 0;
    for (const event of valid) {
      const inserted = (await this.dataSource.query(
        `INSERT INTO "recommendation_events" ("tenant_id", "request_id", "menu_item_id", "type")
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING RETURNING "type"`,
        [tenantId, event.requestId, event.menuItemId, event.type],
      )) as unknown[];
      recorded += inserted.length;
    }
    return { recorded };
  }

  @Interval(86_400_000)
  async purge() {
    const result = (await this.dataSource.query(
      `DELETE FROM "recommendation_requests"
       WHERE "created_at" < now() - make_interval(days => $1)`,
      [RECOMMENDATION_RETENTION_DAYS],
    )) as [unknown[], number];
    this.logger.log({ msg: 'recommendation_purge', removed: result[1] ?? 0 });
  }
}
