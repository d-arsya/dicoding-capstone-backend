import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CatalogService } from '../catalog/catalog.service.js';
import { OrderStatus } from '../orders/entities/order.entity.js';
import { RecommendationSettingsService } from './recommendation-settings.service.js';
import type { RecommendationRole } from './recommendation.schemas.js';

export const MEAL_TIMES = ['pagi', 'siang', 'sore', 'malam'] as const;
export type MealTime = (typeof MEAL_TIMES)[number];

/** Pesanan yang benar-benar terjual (sama dengan menu terlaris chatbot). */
const SOLD_STATUSES = [
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.READY,
  OrderStatus.DELIVERED,
];
const DAY_MS = 86_400_000;
const POPULARITY_DAYS = 30;
const HISTORY_DAYS = 90;
const CACHE_TTL_MS = 60 * 60 * 1000;
/** Pembelian bersama dipakai bila data nyata cukup (rencana-rekomendasi.md 3.2). */
export const CO_PURCHASE_MIN_ORDERS = 300;
export const CO_PURCHASE_MIN_PAIR = 5;
const MAX_PAIRS = 2000;

export type CatalogSignal = {
  id: string;
  name: string;
  categoryId: string;
  role: RecommendationRole;
  price: number;
  available: boolean;
  featured: boolean;
  /** 0-1 di antara menu tenant yang punya data HPP; null bila belum ada. */
  marginPercentile: number | null;
  popularity: Record<MealTime, number>;
};

export type CoPurchasePair = {
  a: string;
  b: string;
  cooc: number;
  lift: number;
};

export type RecommendationSignals = {
  timezone: string;
  catalog: CatalogSignal[];
  companions: Record<string, string[]>;
  coPurchase: {
    active: boolean;
    multiItemOrders: number;
    pairs: CoPurchasePair[];
  };
};

type CachedHistory = {
  cachedAt: number;
  popularity: Map<string, Record<MealTime, number>>;
  margins: Map<string, number>;
  coPurchase: RecommendationSignals['coPurchase'];
};

/** Waktu makan dari jam lokal tenant (rencana-rekomendasi.md 3.2). */
export function mealTimeOf(hour: number): MealTime {
  if (hour < 11) return 'pagi';
  if (hour < 15) return 'siang';
  if (hour < 18) return 'sore';
  return 'malam';
}

/**
 * Data untuk mesin rekomendasi: katalog tersedia + kurasi (selalu terbaru) dan
 * statistik pesanan (di-cache satu jam per tenant). Semua query dikunci tenant.
 */
@Injectable()
export class RecommendationSignalsService {
  private readonly cache = new Map<string, CachedHistory>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly catalog: CatalogService,
    private readonly settings: RecommendationSettingsService,
  ) {}

  async forTenant(
    tenantId: string,
    timezone: string,
  ): Promise<RecommendationSignals> {
    const [menu, settings, history] = await Promise.all([
      this.catalog.getChatbotMenu(tenantId),
      this.settings.get(tenantId),
      this.history(tenantId, timezone),
    ]);
    const roles = new Map(
      settings.categories.map((row) => [row.categoryId, row.role]),
    );
    const featured = new Set(settings.featuredIds);
    const catalog = menu.flatMap((category) =>
      category.items.map((item) => ({
        id: item.id,
        name: item.name,
        categoryId: category.id,
        role: roles.get(category.id) ?? ('utama' as RecommendationRole),
        price: item.price,
        available: item.effectiveAvailable,
        featured: featured.has(item.id),
        marginPercentile: history.margins.get(item.id) ?? null,
        popularity: history.popularity.get(item.id) ?? emptyPopularity(),
      })),
    );
    return {
      timezone,
      catalog,
      companions: Object.fromEntries(
        settings.menus
          .filter((row) => row.companionIds.length)
          .map((row) => [row.menuItemId, row.companionIds]),
      ),
      coPurchase: history.coPurchase,
    };
  }

  private async history(
    tenantId: string,
    timezone: string,
  ): Promise<CachedHistory> {
    const cached = this.cache.get(tenantId);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) return cached;
    const now = Date.now();
    const [popularity, margins, coPurchase] = await Promise.all([
      this.popularity(
        tenantId,
        timezone,
        new Date(now - POPULARITY_DAYS * DAY_MS),
      ),
      this.margins(tenantId, new Date(now - HISTORY_DAYS * DAY_MS)),
      this.coPurchase(tenantId, new Date(now - HISTORY_DAYS * DAY_MS)),
    ]);
    const entry = { cachedAt: now, popularity, margins, coPurchase };
    this.cache.set(tenantId, entry);
    return entry;
  }

  /** Jumlah porsi terjual per waktu makan, dinormalisasi 0-1 terhadap menu terlaris. */
  private async popularity(tenantId: string, timezone: string, since: Date) {
    const rows = (await this.dataSource.query(
      `SELECT i."menu_item_id" AS "menuItemId",
              extract(hour FROM o."created_at" AT TIME ZONE $4)::int AS "hour",
              sum(i."quantity")::int AS "quantity"
       FROM "order_items" i
       JOIN "orders" o ON o."id" = i."order_id" AND o."tenant_id" = i."tenant_id"
       WHERE i."tenant_id" = $1 AND o."status" = ANY($2::order_status[])
         AND o."created_at" >= $3
       GROUP BY 1, 2`,
      [tenantId, SOLD_STATUSES, since, timezone],
    )) as Array<{ menuItemId: string; hour: number; quantity: number }>;
    const totals = new Map<string, Record<MealTime, number>>();
    for (const row of rows) {
      const entry = totals.get(row.menuItemId) ?? emptyPopularity();
      entry[mealTimeOf(row.hour)] += row.quantity;
      totals.set(row.menuItemId, entry);
    }
    const max = emptyPopularity();
    for (const entry of totals.values())
      for (const meal of MEAL_TIMES)
        max[meal] = Math.max(max[meal], entry[meal]);
    for (const entry of totals.values())
      for (const meal of MEAL_TIMES)
        entry[meal] = max[meal] ? round(entry[meal] / max[meal]) : 0;
    return totals;
  }

  /** Persentil margin per porsi (harga jual − median HPP aktual per porsi). */
  private async margins(tenantId: string, since: Date) {
    const rows = (await this.dataSource.query(
      `SELECT i."menu_item_id" AS "menuItemId",
              percentile_cont(0.5) WITHIN GROUP (
                ORDER BY (i."unit_price" + i."option_price_delta")
                         - i."actual_hpp"::numeric / i."quantity"
              ) AS "margin"
       FROM "order_items" i
       JOIN "orders" o ON o."id" = i."order_id" AND o."tenant_id" = i."tenant_id"
       WHERE i."tenant_id" = $1 AND o."status" = ANY($2::order_status[])
         AND o."created_at" >= $3 AND i."hpp_complete" IS TRUE
         AND i."actual_hpp" IS NOT NULL AND i."quantity" > 0
       GROUP BY 1`,
      [tenantId, SOLD_STATUSES, since],
    )) as Array<{ menuItemId: string; margin: string | number }>;
    return percentiles(
      rows.map((row) => ({ id: row.menuItemId, value: Number(row.margin) })),
    );
  }

  /** Pasangan menu dalam pesanan yang sama; aktif bila data nyata cukup. */
  private async coPurchase(tenantId: string, since: Date) {
    const basketsSql = `
      WITH baskets AS (
        SELECT DISTINCT i."order_id", i."menu_item_id"
        FROM "order_items" i
        JOIN "orders" o ON o."id" = i."order_id" AND o."tenant_id" = i."tenant_id"
        WHERE i."tenant_id" = $1 AND o."status" = ANY($2::order_status[])
          AND o."created_at" >= $3
      ),
      multi AS (
        SELECT "order_id" FROM baskets GROUP BY 1 HAVING count(*) >= 2
      )`;
    const params = [tenantId, SOLD_STATUSES, since];
    const [{ orders }] = (await this.dataSource.query(
      `${basketsSql} SELECT count(*)::int AS "orders" FROM multi`,
      params,
    )) as [{ orders: number }];
    if (orders < CO_PURCHASE_MIN_ORDERS)
      return { active: false, multiItemOrders: orders, pairs: [] };
    const rows = (await this.dataSource.query(
      `${basketsSql},
      counts AS (
        SELECT b."menu_item_id", count(*) AS n
        FROM baskets b JOIN multi USING ("order_id") GROUP BY 1
      )
      SELECT a."menu_item_id" AS "a", b."menu_item_id" AS "b", count(*)::int AS "cooc",
             count(*)::float * $4 / (ca.n * cb.n) AS "lift"
      FROM baskets a
      JOIN baskets b ON b."order_id" = a."order_id" AND a."menu_item_id" < b."menu_item_id"
      JOIN multi m ON m."order_id" = a."order_id"
      JOIN counts ca ON ca."menu_item_id" = a."menu_item_id"
      JOIN counts cb ON cb."menu_item_id" = b."menu_item_id"
      GROUP BY a."menu_item_id", b."menu_item_id", ca.n, cb.n
      HAVING count(*) >= $5
      ORDER BY count(*) DESC, a."menu_item_id", b."menu_item_id"
      LIMIT $6`,
      [...params, orders, CO_PURCHASE_MIN_PAIR, MAX_PAIRS],
    )) as CoPurchasePair[];
    return {
      active: true,
      multiItemOrders: orders,
      pairs: rows.map((row) => ({ ...row, lift: round(Number(row.lift)) })),
    };
  }
}

function emptyPopularity(): Record<MealTime, number> {
  return { pagi: 0, siang: 0, sore: 0, malam: 0 };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Peringkat persentil 0-1 (nilai sama mendapat persentil sama). */
export function percentiles(
  rows: Array<{ id: string; value: number }>,
): Map<string, number> {
  const valid = rows.filter((row) => Number.isFinite(row.value));
  const sorted = [...valid].sort((a, b) => a.value - b.value);
  const result = new Map<string, number>();
  for (const row of valid) {
    const below = sorted.filter((other) => other.value < row.value).length;
    result.set(
      row.id,
      sorted.length > 1 ? round(below / (sorted.length - 1)) : 1,
    );
  }
  return result;
}
