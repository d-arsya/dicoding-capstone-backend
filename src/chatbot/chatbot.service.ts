import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CatalogService } from '../catalog/catalog.service.js';
import { OrderStatus } from '../orders/entities/order.entity.js';
import {
  computeOpeningStatus,
  upcomingClosures,
} from '../restaurant/opening-status.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { restaurantNotReady } from './chatbot-errors.js';
import type { ChatSession } from './chatbot.types.js';

const BEST_SELLER_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Di bawah jumlah order ini data terlaris dianggap belum cukup (PRD 7.3). */
const BEST_SELLER_MIN_ORDERS = 20;
const BEST_SELLER_LIMIT = 10;
/** Ranking disimpan lebih panjang agar tetap ada kandidat setelah menu habis disaring. */
const BEST_SELLER_RANKING_SIZE = 50;
const BEST_SELLER_CACHE_TTL_MS = 10 * 60 * 1000;
/** Libur yang dikirim ke chatbot; cukup untuk pertanyaan "minggu depan buka?". */
const UPCOMING_CLOSURE_DAYS = 30;
const SOLD_STATUSES = [
  OrderStatus.PAID,
  OrderStatus.PROCESSING,
  OrderStatus.READY,
  OrderStatus.DELIVERED,
];

@Injectable()
export class ChatbotService {
  private readonly rankingCache = new Map<
    string,
    { cachedAt: number; menuItemIds: string[] }
  >();

  constructor(
    private readonly dataSource: DataSource,
    private readonly catalogService: CatalogService,
    private readonly restaurantService: RestaurantService,
  ) {}

  async getContext({ tenant, table }: ChatSession) {
    const taxRate = await this.restaurantService.getCurrentTaxRate(tenant.id);
    if (!taxRate) throw restaurantNotReady();
    const categories = await this.catalogService.getChatbotMenu(tenant.id);
    const available = new Set(
      categories
        .flatMap((category) => category.items)
        .filter((item) => item.effectiveAvailable)
        .map((item) => item.id),
    );
    const ranking = await this.bestSellerRanking(tenant.id);
    const info = await this.restaurantService.getInfo(tenant.id);
    const now = new Date();
    return {
      generatedAt: now.toISOString(),
      tenant: {
        name: tenant.name,
        city: tenant.city,
        timezone: tenant.timezone,
        paymentMethods: [
          { method: 'cash' as const, enabled: true },
          {
            method: 'qris' as const,
            enabled: Boolean(tenant.qrisStorageKey && tenant.qrisPayload),
          },
        ],
        priceIncludesTax: false as const,
        taxRateBps: taxRate.rateBps,
        knowledge: tenant.chatbotKnowledge,
        info: {
          weeklyHours: info.weeklyHours,
          upcomingClosures: upcomingClosures(
            info.closures,
            tenant.timezone,
            now,
            UPCOMING_CLOSURE_DAYS,
          ),
          // Password yang disembunyikan tidak pernah dikirim ke model (kontrak 3.4).
          wifi: info.wifiSsid
            ? {
                ssid: info.wifiSsid,
                password: info.wifiPasswordHidden ? null : info.wifiPassword,
                passwordHidden: info.wifiPasswordHidden,
              }
            : null,
          reservation: {
            accepted: info.reservationAccepted,
            contact: info.reservationContact,
            note: info.reservationNote,
          },
          policies: {
            halal: info.halalStatus,
            takeaway: info.takeawayAvailable,
            outsideFood: info.outsideFoodAllowed,
            note: info.policyNote,
          },
          facilities: info.facilities,
          facilityNote: info.facilityNote,
        },
        openingStatus: computeOpeningStatus(
          info.weeklyHours,
          info.closures,
          tenant.timezone,
          now,
        ),
      },
      table: { code: table.code, name: table.name },
      categories,
      bestSellers: ranking
        .filter((menuItemId) => available.has(menuItemId))
        .slice(0, BEST_SELLER_LIMIT),
    };
  }

  /** Menu terlaris 30 hari terakhir menurut quantity terjual, belum disaring ketersediaan. */
  private async bestSellerRanking(tenantId: string): Promise<string[]> {
    const cached = this.rankingCache.get(tenantId);
    if (cached && Date.now() - cached.cachedAt < BEST_SELLER_CACHE_TTL_MS)
      return cached.menuItemIds;

    const since = new Date(Date.now() - BEST_SELLER_WINDOW_MS);
    const [{ count }] = (await this.dataSource.query(
      `SELECT count(*)::int AS "count"
       FROM "orders"
       WHERE "tenant_id" = $1 AND "status" = ANY($2::order_status[]) AND "created_at" >= $3`,
      [tenantId, SOLD_STATUSES, since],
    )) as [{ count: number }];
    const rows =
      count < BEST_SELLER_MIN_ORDERS
        ? []
        : ((await this.dataSource.query(
            `SELECT "item"."menu_item_id" AS "menuItemId"
             FROM "order_items" "item"
             INNER JOIN "orders" "order"
               ON "order"."id" = "item"."order_id" AND "order"."tenant_id" = "item"."tenant_id"
             WHERE "item"."tenant_id" = $1
               AND "order"."status" = ANY($2::order_status[])
               AND "order"."created_at" >= $3
             GROUP BY "item"."menu_item_id"
             ORDER BY SUM("item"."quantity") DESC, "item"."menu_item_id" ASC
             LIMIT $4`,
            [tenantId, SOLD_STATUSES, since, BEST_SELLER_RANKING_SIZE],
          )) as Array<{ menuItemId: string }>);
    const menuItemIds = rows.map((row) => row.menuItemId);
    this.rankingCache.set(tenantId, { cachedAt: Date.now(), menuItemIds });
    return menuItemIds;
  }
}
