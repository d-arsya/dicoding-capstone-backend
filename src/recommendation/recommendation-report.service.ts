import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OrderStatus } from '../orders/entities/order.entity.js';
import { CO_PURCHASE_MIN_ORDERS } from './recommendation-signals.service.js';

/** Selisih kelompok baru ditampilkan bila tiap kelompok punya pesanan sebanyak ini. */
export const MIN_ORDERS_PER_GROUP = 100;
const SOLD_STATUSES = [
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.READY,
  OrderStatus.DELIVERED,
];

type GroupRow = {
  holdout: boolean;
  orders: number;
  itemsMean: number | null;
  itemsStd: number | null;
  valueMean: number | null;
  valueStd: number | null;
};

export type GroupStats = {
  orders: number;
  itemsPerOrder: number | null;
  orderValue: number | null;
};

export type Difference = { value: number; ciLow: number; ciHigh: number };

/** Selisih rata-rata dengan selang kepercayaan 95% (Welch, pendekatan normal). */
export function meanDifference(
  treatment: { mean: number; std: number; n: number },
  holdout: { mean: number; std: number; n: number },
): Difference {
  const value = treatment.mean - holdout.mean;
  const se = Math.sqrt(
    treatment.std ** 2 / treatment.n + holdout.std ** 2 / holdout.n,
  );
  const round = (number: number) => Math.round(number * 100) / 100;
  return {
    value: round(value),
    ciLow: round(value - 1.96 * se),
    ciHigh: round(value + 1.96 * se),
  };
}

/**
 * Laporan rekomendasi (rencana-rekomendasi.md Fase R4): daftar yang dilayani, corong
 * tampil → klik → tambah per tempat dan sumber, pendapatan baris dari rekomendasi,
 * dan perbandingan pesanan sesi rekomendasi vs kelompok pembanding.
 */
@Injectable()
export class RecommendationReportService {
  constructor(private readonly dataSource: DataSource) {}

  async report(tenantIds: string[], start: Date, end: Date) {
    if (!tenantIds.length) return null;
    const params = [tenantIds, start, end];
    const [served, funnel, attributed, groups] = await Promise.all([
      this.dataSource.query(
        `SELECT count(*) FILTER (WHERE NOT "holdout")::int AS "served",
                count(*) FILTER (WHERE "holdout")::int AS "holdout",
                count(*) FILTER (WHERE "fallback")::int AS "fallback"
         FROM "recommendation_requests"
         WHERE "tenant_id" = ANY($1::uuid[]) AND "created_at" >= $2 AND "created_at" < $3`,
        params,
      ) as Promise<[{ served: number; holdout: number; fallback: number }]>,
      this.dataSource.query(
        `SELECT r."surface", item ->> 'source' AS "source", e."type", count(*)::int AS "count"
         FROM "recommendation_events" e
         JOIN "recommendation_requests" r
           ON r."tenant_id" = e."tenant_id" AND r."id" = e."request_id"
         CROSS JOIN LATERAL jsonb_array_elements(r."items") AS item
         WHERE item ->> 'menuItemId' = e."menu_item_id"::text
           AND e."tenant_id" = ANY($1::uuid[]) AND e."created_at" >= $2 AND e."created_at" < $3
         GROUP BY 1, 2, 3`,
        params,
      ) as Promise<
        Array<{ surface: string; source: string; type: string; count: number }>
      >,
      this.dataSource.query(
        `SELECT count(*)::int AS "lines", coalesce(sum(i."line_total"), 0)::bigint AS "revenue"
         FROM "order_items" i
         JOIN "orders" o ON o."id" = i."order_id" AND o."tenant_id" = i."tenant_id"
         WHERE i."tenant_id" = ANY($1::uuid[]) AND i."recommendation_request_id" IS NOT NULL
           AND o."status" = ANY($4::order_status[])
           AND o."created_at" >= $2 AND o."created_at" < $3`,
        [...params, SOLD_STATUSES],
      ) as Promise<[{ lines: number; revenue: string | number }]>,
      // Kelompok sesi dari daftar proaktif yang pernah dilayani ke sesi itu.
      this.dataSource.query(
        `WITH sessions AS (
           SELECT "tenant_id", "session_key", bool_or("holdout") AS "holdout"
           FROM "recommendation_requests"
           WHERE "tenant_id" = ANY($1::uuid[]) AND "session_key" IS NOT NULL
             AND "surface" IN ('keranjang', 'menu')
           GROUP BY 1, 2
         ),
         orders AS (
           SELECT o."tenant_id", o."recommendation_session" AS "session_key",
                  o."subtotal"::float AS "value", sum(i."quantity")::float AS "items"
           FROM "orders" o
           JOIN "order_items" i ON i."order_id" = o."id" AND i."tenant_id" = o."tenant_id"
           WHERE o."tenant_id" = ANY($1::uuid[]) AND o."recommendation_session" IS NOT NULL
             AND o."status" = ANY($4::order_status[])
             AND o."created_at" >= $2 AND o."created_at" < $3
           GROUP BY o."id"
         )
         SELECT s."holdout", count(*)::int AS "orders",
                avg(x."items")::float AS "itemsMean", stddev_samp(x."items")::float AS "itemsStd",
                avg(x."value")::float AS "valueMean", stddev_samp(x."value")::float AS "valueStd"
         FROM orders x
         JOIN sessions s ON s."tenant_id" = x."tenant_id" AND s."session_key" = x."session_key"
         GROUP BY 1`,
        [...params, SOLD_STATUSES],
      ) as Promise<GroupRow[]>,
    ]);

    const stages = new Map<string, Record<string, number>>();
    for (const row of funnel) {
      const key = `${row.surface}|${row.source}`;
      stages.set(key, { ...stages.get(key), [row.type]: row.count });
    }
    const [summary] = served;
    return {
      served: summary.served,
      holdoutServed: summary.holdout,
      fallbackBps: summary.served
        ? Math.round((summary.fallback * 10_000) / summary.served)
        : null,
      funnel: [...stages.entries()]
        .map(([key, counts]) => {
          const [surface = '', source = ''] = key.split('|');
          const tampil = counts.tampil ?? 0;
          const tambah = counts.tambah ?? 0;
          return {
            surface,
            source,
            tampil,
            klik: counts.klik ?? 0,
            tambah,
            addRateBps: tampil ? Math.round((tambah * 10_000) / tampil) : null,
          };
        })
        .sort((a, b) => b.tampil - a.tampil),
      attributed: {
        lines: attributed[0].lines,
        revenue: Number(attributed[0].revenue),
      },
      comparison: compare(groups),
    };
  }

  /**
   * Status ambang pembelian bersama per tenant (rencana-rekomendasi.md R5): pesanan
   * berisi >= 2 menu dalam 90 hari terakhir, dengan definisi yang sama seperti sinyal.
   */
  async coPurchaseStatus(tenantIds: string[]) {
    if (!tenantIds.length) return [];
    const rows = (await this.dataSource.query(
      `SELECT o."tenant_id"::text AS "tenantId", count(*)::int AS "orders"
       FROM "orders" o
       WHERE o."tenant_id" = ANY($1::uuid[]) AND o."status" = ANY($2::order_status[])
         AND o."created_at" >= now() - interval '90 days'
         AND (SELECT count(DISTINCT i."menu_item_id") FROM "order_items" i
              WHERE i."order_id" = o."id" AND i."tenant_id" = o."tenant_id") >= 2
       GROUP BY 1`,
      [tenantIds, SOLD_STATUSES],
    )) as Array<{ tenantId: string; orders: number }>;
    const byTenant = new Map(rows.map((row) => [row.tenantId, row.orders]));
    return tenantIds.map((tenantId) => {
      const multiItemOrders = byTenant.get(tenantId) ?? 0;
      return {
        tenantId,
        multiItemOrders,
        threshold: CO_PURCHASE_MIN_ORDERS,
        active: multiItemOrders >= CO_PURCHASE_MIN_ORDERS,
      };
    });
  }
}

function stats(row: GroupRow | undefined): GroupStats {
  const round = (value: number | null) =>
    value === null ? null : Math.round(value * 100) / 100;
  return {
    orders: row?.orders ?? 0,
    itemsPerOrder: round(row?.itemsMean ?? null),
    orderValue: round(row?.valueMean ?? null),
  };
}

function compare(groups: GroupRow[]) {
  const treatment = groups.find((row) => !row.holdout);
  const holdout = groups.find((row) => row.holdout);
  const enough =
    (treatment?.orders ?? 0) >= MIN_ORDERS_PER_GROUP &&
    (holdout?.orders ?? 0) >= MIN_ORDERS_PER_GROUP;
  const diff = (pick: 'items' | 'value') =>
    treatment && holdout
      ? meanDifference(
          {
            mean: treatment[`${pick}Mean`] ?? 0,
            std: treatment[`${pick}Std`] ?? 0,
            n: treatment.orders,
          },
          {
            mean: holdout[`${pick}Mean`] ?? 0,
            std: holdout[`${pick}Std`] ?? 0,
            n: holdout.orders,
          },
        )
      : null;
  return {
    minOrdersPerGroup: MIN_ORDERS_PER_GROUP,
    enough,
    recommended: stats(treatment),
    holdout: stats(holdout),
    // Selisih hanya diberikan bila data cukup, agar tidak dibaca dari sampel kecil.
    itemsPerOrderDiff: enough ? diff('items') : null,
    orderValueDiff: enough ? diff('value') : null,
  };
}
