import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  invalidCompanions,
  recommendationCategoryNotFound,
  recommendationMenuNotFound,
} from './recommendation-errors.js';
import {
  DEFAULT_ROLE,
  type CategoryRoleInput,
  type MenuRecommendationInput,
  type RecommendationRole,
} from './recommendation.schemas.js';

/** Kurasi pemilik: peran kategori, menu Andalan, dan pendamping pilihan. */
@Injectable()
export class RecommendationSettingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
  ) {}

  async get(tenantId: string) {
    const [categories, featured, companions] = await Promise.all([
      this.dataSource.query(
        `SELECT c."id" AS "categoryId", c."name", r."role"
         FROM "categories" c
         LEFT JOIN "recommendation_category_roles" r
           ON r."tenant_id" = c."tenant_id" AND r."category_id" = c."id"
         WHERE c."tenant_id" = $1
         ORDER BY c."sort_order", c."name", c."id"`,
        [tenantId],
      ) as Promise<
        Array<{ categoryId: string; name: string; role: string | null }>
      >,
      this.dataSource.query(
        `SELECT "menu_item_id" AS "menuItemId" FROM "recommendation_featured_items"
         WHERE "tenant_id" = $1 ORDER BY "created_at", "menu_item_id"`,
        [tenantId],
      ) as Promise<Array<{ menuItemId: string }>>,
      this.dataSource.query(
        `SELECT "menu_item_id" AS "menuItemId", "companion_menu_item_id" AS "companionId"
         FROM "recommendation_companions"
         WHERE "tenant_id" = $1 ORDER BY "menu_item_id", "position"`,
        [tenantId],
      ) as Promise<Array<{ menuItemId: string; companionId: string }>>,
    ]);
    const featuredIds = featured.map((row) => row.menuItemId);
    const byMenu = new Map<string, string[]>();
    for (const row of companions)
      byMenu.set(row.menuItemId, [
        ...(byMenu.get(row.menuItemId) ?? []),
        row.companionId,
      ]);
    const menuIds = new Set([...featuredIds, ...byMenu.keys()]);
    const referenced = [
      ...new Set([...menuIds, ...companions.map((row) => row.companionId)]),
    ];
    const names = referenced.length
      ? ((await this.dataSource.query(
          `SELECT "id", "name" FROM "menu_items"
           WHERE "tenant_id" = $1 AND "id" = ANY($2::uuid[])`,
          [tenantId, referenced],
        )) as Array<{ id: string; name: string }>)
      : [];
    return {
      categories: categories.map((row) => ({
        categoryId: row.categoryId,
        name: row.name,
        role: (row.role ?? DEFAULT_ROLE) as RecommendationRole,
        configured: row.role !== null,
      })),
      featuredIds,
      menus: [...menuIds].map((menuItemId) => ({
        menuItemId,
        featured: featuredIds.includes(menuItemId),
        companionIds: byMenu.get(menuItemId) ?? [],
      })),
      // Nama menu yang dirujuk, agar backoffice tidak perlu memuat seluruh katalog.
      menuNames: Object.fromEntries(names.map((row) => [row.id, row.name])),
    };
  }

  async setCategoryRole(
    actor: AuthenticatedUser,
    categoryId: string,
    input: CategoryRoleInput,
    requestId: string | null,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const [exists] = (await manager.query(
        `SELECT 1 FROM "categories" WHERE "tenant_id" = $1 AND "id" = $2`,
        [actor.tenantId, categoryId],
      )) as unknown[];
      if (!exists) throw recommendationCategoryNotFound();
      await manager.query(
        `INSERT INTO "recommendation_category_roles" ("tenant_id", "category_id", "role")
         VALUES ($1, $2, $3)
         ON CONFLICT ("tenant_id", "category_id")
         DO UPDATE SET "role" = EXCLUDED."role", "updated_at" = now()`,
        [actor.tenantId, categoryId, input.role],
      );
      await this.audit(
        manager,
        actor,
        'recommendation.category_role.updated',
        categoryId,
        requestId,
        {
          role: input.role,
        },
      );
    });
    return this.get(actor.tenantId);
  }

  /** Mengganti status Andalan dan seluruh daftar pendamping satu menu sekaligus. */
  async setMenu(
    actor: AuthenticatedUser,
    menuItemId: string,
    input: MenuRecommendationInput,
    requestId: string | null,
  ) {
    const { tenantId } = actor;
    await this.dataSource.transaction(async (manager) => {
      const ids = [menuItemId, ...input.companionIds];
      const rows = (await manager.query(
        `SELECT "id", "is_active" AS "isActive" FROM "menu_items"
         WHERE "tenant_id" = $1 AND "id" = ANY($2::uuid[])`,
        [tenantId, ids],
      )) as Array<{ id: string; isActive: boolean }>;
      const found = new Map(rows.map((row) => [row.id, row.isActive]));
      if (!found.has(menuItemId)) throw recommendationMenuNotFound();
      if (
        input.companionIds.some(
          (id) => id === menuItemId || found.get(id) !== true,
        )
      )
        throw invalidCompanions();
      await replaceMenuSettings(manager, tenantId, menuItemId, input);
      await this.audit(
        manager,
        actor,
        'recommendation.menu.updated',
        menuItemId,
        requestId,
        {
          featured: input.featured,
          companionIds: input.companionIds,
        },
      );
    });
    return this.get(tenantId);
  }

  private audit(
    manager: EntityManager,
    actor: AuthenticatedUser,
    action: string,
    targetId: string,
    requestId: string | null,
    metadata: Record<string, unknown>,
  ) {
    return this.authService.writeAudit(manager, {
      tenantId: actor.tenantId,
      actorUserId: actor.id,
      action,
      targetType: 'master_data',
      targetId,
      requestId,
      metadata,
    });
  }
}

async function replaceMenuSettings(
  manager: EntityManager,
  tenantId: string,
  menuItemId: string,
  input: MenuRecommendationInput,
) {
  await manager.query(
    `DELETE FROM "recommendation_companions" WHERE "tenant_id" = $1 AND "menu_item_id" = $2`,
    [tenantId, menuItemId],
  );
  for (const [index, companionId] of input.companionIds.entries())
    await manager.query(
      `INSERT INTO "recommendation_companions"
         ("tenant_id", "menu_item_id", "companion_menu_item_id", "position")
       VALUES ($1, $2, $3, $4)`,
      [tenantId, menuItemId, companionId, index + 1],
    );
  if (input.featured)
    await manager.query(
      `INSERT INTO "recommendation_featured_items" ("tenant_id", "menu_item_id")
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [tenantId, menuItemId],
    );
  else
    await manager.query(
      `DELETE FROM "recommendation_featured_items" WHERE "tenant_id" = $1 AND "menu_item_id" = $2`,
      [tenantId, menuItemId],
    );
}
