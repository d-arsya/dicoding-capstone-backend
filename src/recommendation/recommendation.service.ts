import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  RestaurantConfigEntity,
  TenantStatus,
} from '../restaurant/entities/restaurant-config.entity.js';
import { RestaurantTableEntity } from '../tables/entities/restaurant-table.entity.js';
import {
  RecommendationClient,
  RecommendationUnavailableError,
} from './recommendation.client.js';
import {
  mealTimeOf,
  RecommendationSignalsService,
  type MealTime,
  type RecommendationSignals,
} from './recommendation-signals.service.js';
import type { RecommendationSurface } from './recommendation.schemas.js';

/** Sesi kelompok pembanding tidak diberi rekomendasi proaktif (rencana 3.2). */
export const HOLDOUT_PERCENT = 10;
const PROACTIVE_SURFACES: ReadonlySet<RecommendationSurface> = new Set([
  'keranjang',
  'menu',
]);
export const SURFACE_LIMITS: Record<RecommendationSurface, number> = {
  keranjang: 3,
  menu: 5,
  chat: 5,
  chat_tambahan: 2,
  kasir: 3,
};

export type RecommendationSource =
  | 'kurasi'
  | 'pembelian_bersama'
  | 'kategori'
  | 'terlaris'
  | 'andalan'
  | 'terlaris_cadangan';

export type RecommendationInput = {
  surface: RecommendationSurface;
  cart: string[];
  anchor?: string | undefined;
  /** Id sesi kunjungan untuk holdout (id acak per tab di halaman menu QR). */
  sessionKey?: string | undefined;
};

/** Sesi masuk kelompok pembanding secara deterministik dari tenant + id sesi. */
export function inHoldout(tenantId: string, sessionKey: string): boolean {
  const digest = createHash('sha256')
    .update(`${tenantId}:${sessionKey}`)
    .digest();
  return digest.readUInt32BE(0) % 100 < HOLDOUT_PERCENT;
}

/**
 * Pintu tunggal rekomendasi (rencana-rekomendasi.md 4.1): holdout, sinyal tenant,
 * panggilan layanan AI dengan cadangan terlaris, lalu penyaringan ulang.
 */
@Injectable()
export class RecommendationService {
  private readonly logger = new Logger(RecommendationService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly signals: RecommendationSignalsService,
    private readonly client: RecommendationClient,
  ) {}

  /** Tenant dari token meja publik; meja nonaktif atau tenant nonaktif = tidak ditemukan. */
  async tenantForTable(tableToken: string) {
    const table = await this.dataSource
      .getRepository(RestaurantTableEntity)
      .findOne({ where: { qrToken: tableToken, isActive: true } });
    const tenant = table
      ? await this.dataSource
          .getRepository(RestaurantConfigEntity)
          .findOneBy({ id: table.tenantId, status: TenantStatus.ACTIVE })
      : null;
    if (!tenant)
      throw new NotFoundException({
        code: 'TABLE_NOT_FOUND',
        message: 'Meja tidak ditemukan',
      });
    return { tenantId: tenant.id, timezone: tenant.timezone };
  }

  async tenantById(tenantId: string) {
    const tenant = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: tenantId });
    if (!tenant)
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant tidak ditemukan',
      });
    return { tenantId: tenant.id, timezone: tenant.timezone };
  }

  async recommend(
    tenant: { tenantId: string; timezone: string },
    input: RecommendationInput,
    now: Date = new Date(),
  ) {
    const requestId = randomUUID();
    const mealTime = mealTimeOf(localHour(now, tenant.timezone));
    if (
      PROACTIVE_SURFACES.has(input.surface) &&
      input.sessionKey &&
      inHoldout(tenant.tenantId, input.sessionKey)
    ) {
      await this.record(tenant.tenantId, requestId, input, mealTime, {
        holdout: true,
        fallback: false,
        items: [],
      });
      return { requestId, holdout: true, mealTime, items: [] };
    }

    const signals = await this.signals.forTenant(
      tenant.tenantId,
      tenant.timezone,
    );
    const limit = SURFACE_LIMITS[input.surface];
    let items: Array<{
      menuItemId: string;
      source: RecommendationSource;
      anchor: string | null;
    }>;
    let usedFallback = false;
    try {
      const response = await this.client.recommend({
        tenantId: tenant.tenantId,
        surface: input.surface,
        limit,
        mealTime,
        cart: input.cart,
        anchor: input.anchor ?? null,
        catalog: signals.catalog.map((item) => ({
          id: item.id,
          categoryId: item.categoryId,
          role: item.role,
          available: item.available,
          featured: item.featured,
          marginPercentile: item.marginPercentile,
          popularity: item.popularity,
        })),
        companions: signals.companions,
        coPurchase: {
          active: signals.coPurchase.active,
          pairs: signals.coPurchase.pairs,
        },
      });
      items = response.items.map((item) => ({
        menuItemId: item.menuItemId,
        source: item.source,
        anchor: item.anchor,
      }));
    } catch (error) {
      if (!(error instanceof RecommendationUnavailableError)) throw error;
      this.logger.warn({
        msg: 'recommendation_fallback',
        tenantId: tenant.tenantId,
        surface: input.surface,
        reason: error.message,
      });
      items = fallback(signals, input.cart, mealTime, limit);
      usedFallback = true;
    }

    // Ketersediaan bisa berubah sejak layanan AI menyusun daftar: saring ulang.
    const available = new Set(
      signals.catalog.filter((item) => item.available).map((item) => item.id),
    );
    const excluded = new Set([...input.cart, input.anchor]);
    const served = items
      .filter(
        (item) =>
          available.has(item.menuItemId) && !excluded.has(item.menuItemId),
      )
      .slice(0, limit);
    await this.record(tenant.tenantId, requestId, input, mealTime, {
      holdout: false,
      fallback: usedFallback,
      items: served,
    });
    return { requestId, holdout: false, mealTime, items: served };
  }

  /**
   * Daftar yang dilayani disimpan agar event dan atribusi pesanan bisa divalidasi;
   * kegagalan menyimpan tidak boleh menggagalkan rekomendasi.
   */
  private async record(
    tenantId: string,
    requestId: string,
    input: RecommendationInput,
    mealTime: MealTime,
    result: {
      holdout: boolean;
      fallback: boolean;
      items: Array<{
        menuItemId: string;
        source: string;
        anchor: string | null;
      }>;
    },
  ) {
    try {
      await this.dataSource.query(
        `INSERT INTO "recommendation_requests"
           ("id", "tenant_id", "surface", "session_key", "holdout", "fallback", "meal_time", "items")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          requestId,
          tenantId,
          input.surface,
          input.sessionKey ?? null,
          result.holdout,
          result.fallback,
          mealTime,
          JSON.stringify(result.items),
        ],
      );
    } catch (error) {
      this.logger.error({
        msg: 'recommendation_record_failed',
        tenantId,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}

/** Cadangan saat layanan AI tidak tersedia: terlaris pada waktu makan ini. */
export function fallback(
  signals: RecommendationSignals,
  cart: string[],
  mealTime: MealTime,
  limit: number,
) {
  const inCart = new Set(cart);
  return signals.catalog
    .filter(
      (item) =>
        item.available &&
        item.role !== 'lainnya' &&
        !inCart.has(item.id) &&
        item.popularity[mealTime] > 0,
    )
    .sort((a, b) => b.popularity[mealTime] - a.popularity[mealTime])
    .slice(0, limit)
    .map((item) => ({
      menuItemId: item.id,
      source: 'terlaris_cadangan' as const,
      anchor: null,
    }));
}

function localHour(date: Date, timezone: string): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(date),
  );
}
