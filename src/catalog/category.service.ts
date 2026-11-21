import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { CategoryEntity } from './entities/category.entity.js';
import { MenuItemEntity } from './entities/menu-item.entity.js';
import { audit } from './catalog-audit.js';
import { categoryNotFound, throwUnique } from './catalog-errors.js';
import { getCategory } from './catalog-helpers.js';
import { toCategory } from './catalog-mappers.js';
import type {
  CategoryCreateInput,
  CategoryListInput,
  CategoryUpdateInput,
} from './catalog.schemas.js';

@Injectable()
export class CategoryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
  ) {}

  async listCategories(actor: AuthenticatedUser, input: CategoryListInput) {
    const repository = this.dataSource.getRepository(CategoryEntity);
    const query = repository
      .createQueryBuilder('category')
      .where('category.tenant_id = :tenantId', { tenantId: actor.tenantId });
    if (input.search) {
      query.andWhere('category.name ILIKE :search', {
        search: `%${input.search}%`,
      });
    }
    if (input.isActive !== undefined)
      query.andWhere('category.is_active = :isActive', {
        isActive: input.isActive,
      });
    const [categories, total] = await query
      .orderBy('category.sort_order', 'ASC')
      .addOrderBy('category.name', 'ASC')
      .addOrderBy('category.id', 'ASC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    const counts = await this.itemCounts(
      actor.tenantId,
      categories.map((category) => category.id),
    );
    return new PaginatedResult(
      categories.map((category) => ({
        ...toCategory(category),
        itemCount: counts.get(category.id) ?? 0,
      })),
      { page: input.page, limit: input.limit, total },
    );
  }

  async createCategory(
    actor: AuthenticatedUser,
    input: CategoryCreateInput,
    requestId: string | null,
  ) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const category = manager.getRepository(CategoryEntity).create({
          id: randomUUID(),
          tenantId: actor.tenantId,
          ...input,
          description: input.description ?? null,
        });
        await manager.getRepository(CategoryEntity).save(category);
        await audit(
          this.authService,
          manager,
          actor,
          'category.created',
          category.id,
          requestId,
          { name: category.name },
        );
        return toCategory(category);
      });
    } catch (error) {
      throwUnique(
        error,
        'CATEGORY_NAME_EXISTS',
        'Nama kategori sudah digunakan',
      );
      throw error;
    }
  }

  async updateCategory(
    actor: AuthenticatedUser,
    id: string,
    input: CategoryUpdateInput,
    requestId: string | null,
  ) {
    await getCategory(this.dataSource, actor.tenantId, id);
    try {
      const updated = await this.dataSource.transaction(async (manager) => {
        const locked = await manager.getRepository(CategoryEntity).findOne({
          where: { tenantId: actor.tenantId, id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked) throw categoryNotFound();
        Object.assign(locked, input);
        await manager.getRepository(CategoryEntity).save(locked);
        await audit(
          this.authService,
          manager,
          actor,
          'category.updated',
          id,
          requestId,
          {
            fields: Object.keys(input),
          },
        );
        return locked;
      });
      return toCategory(updated);
    } catch (error) {
      throwUnique(
        error,
        'CATEGORY_NAME_EXISTS',
        'Nama kategori sudah digunakan',
      );
      throw error;
    }
  }

  private async itemCounts(tenantId: string, ids: string[]) {
    if (!ids.length) return new Map<string, number>();
    const rows = await this.dataSource
      .getRepository(MenuItemEntity)
      .createQueryBuilder('item')
      .select('item.category_id', 'categoryId')
      .addSelect('COUNT(*)', 'count')
      .where('item.category_id IN (:...ids)', { ids })
      .andWhere('item.tenant_id = :tenantId', { tenantId })
      .groupBy('item.category_id')
      .getRawMany<{ categoryId: string; count: string }>();
    return new Map(rows.map((row) => [row.categoryId, Number(row.count)]));
  }
}
