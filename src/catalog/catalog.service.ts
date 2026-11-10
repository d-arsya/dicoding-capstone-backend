import {
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { S3StorageClient } from '../integrations/s3/s3-storage.client.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CategoryEntity } from './entities/category.entity.js';
import { MenuItemEntity } from './entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from './entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from './entities/menu-option-group.entity.js';
import type {
  CategoryCreateInput,
  CategoryListInput,
  CategoryUpdateInput,
  ImageConfirmInput,
  ImageUploadInput,
  MenuItemCreateInput,
  MenuItemListInput,
  MenuItemUpdateInput,
  MenuOptionChoiceCreateInput,
  MenuOptionChoiceUpdateInput,
  MenuOptionGroupCreateInput,
  MenuOptionGroupUpdateInput,
} from './catalog.schemas.js';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const DOWNLOAD_TTL_SECONDS = 900;

@Injectable()
export class CatalogService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
    private readonly restaurantService: RestaurantService,
    private readonly storage: S3StorageClient,
    private readonly inventoryService: InventoryService,
  ) {}

  async listCategories(input: CategoryListInput) {
    const repository = this.dataSource.getRepository(CategoryEntity);
    const query = repository.createQueryBuilder('category');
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
      categories.map((category) => category.id),
    );
    return new PaginatedResult(
      categories.map((category) => ({
        ...this.toCategory(category),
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
          ...input,
          description: input.description ?? null,
        });
        await manager.getRepository(CategoryEntity).save(category);
        await this.audit(
          manager,
          actor,
          'category.created',
          category.id,
          requestId,
          { name: category.name },
        );
        return this.toCategory(category);
      });
    } catch (error) {
      this.throwUnique(
        error,
        'CATEGORY_NAME_EXISTS',
        'Category name is already in use',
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
    await this.getCategory(id);
    try {
      const updated = await this.dataSource.transaction(async (manager) => {
        const locked = await manager
          .getRepository(CategoryEntity)
          .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!locked) throw this.categoryNotFound();
        Object.assign(locked, input);
        await manager.getRepository(CategoryEntity).save(locked);
        await this.audit(manager, actor, 'category.updated', id, requestId, {
          fields: Object.keys(input),
        });
        return locked;
      });
      return this.toCategory(updated);
    } catch (error) {
      this.throwUnique(
        error,
        'CATEGORY_NAME_EXISTS',
        'Category name is already in use',
      );
      throw error;
    }
  }

  async listMenuItems(input: MenuItemListInput) {
    const query = this.dataSource
      .getRepository(MenuItemEntity)
      .createQueryBuilder('item');
    if (input.search)
      query.andWhere('item.name ILIKE :search', {
        search: `%${input.search}%`,
      });
    if (input.categoryId)
      query.andWhere('item.category_id = :categoryId', {
        categoryId: input.categoryId,
      });
    if (input.isActive !== undefined)
      query.andWhere('item.is_active = :isActive', {
        isActive: input.isActive,
      });
    if (input.isAvailable !== undefined)
      query.andWhere('item.is_available = :isAvailable', {
        isAvailable: input.isAvailable,
      });
    const [items, total] = await query
      .orderBy('item.sort_order', 'ASC')
      .addOrderBy('item.name', 'ASC')
      .addOrderBy('item.id', 'ASC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    const availability = await this.inventoryService.getAvailabilityMap(
      items.map((item) => item.id),
    );
    return new PaginatedResult(
      await Promise.all(
        items.map((item) =>
          this.toMenuItem(item, false, undefined, undefined, availability),
        ),
      ),
      { page: input.page, limit: input.limit, total },
    );
  }

  async getMenuItem(id: string) {
    const item = await this.getMenuItemEntity(id);
    const availability = await this.inventoryService.getAvailabilityMap([id]);
    return this.toMenuItem(item, true, undefined, undefined, availability);
  }

  async createMenuItem(
    actor: AuthenticatedUser,
    input: MenuItemCreateInput,
    requestId: string | null,
  ) {
    await this.requireCategory(input.categoryId);
    const item = await this.dataSource.transaction(async (manager) => {
      const created = manager.getRepository(MenuItemEntity).create({
        id: randomUUID(),
        ...input,
        description: input.description ?? null,
        imageStorageKey: null,
      });
      await manager.getRepository(MenuItemEntity).save(created);
      await this.audit(
        manager,
        actor,
        'menu_item.created',
        created.id,
        requestId,
        { categoryId: created.categoryId },
      );
      return created;
    });
    return this.getMenuItem(item.id);
  }

  async updateMenuItem(
    actor: AuthenticatedUser,
    id: string,
    input: MenuItemUpdateInput,
    requestId: string | null,
  ) {
    if (input.categoryId) await this.requireCategory(input.categoryId);
    const updated = await this.dataSource.transaction(async (manager) => {
      const item = await manager
        .getRepository(MenuItemEntity)
        .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!item) throw this.menuNotFound();
      Object.assign(item, input);
      await manager.getRepository(MenuItemEntity).save(item);
      await this.audit(manager, actor, 'menu_item.updated', id, requestId, {
        fields: Object.keys(input),
      });
      return item;
    });
    return this.getMenuItem(updated.id);
  }

  async createOptionGroup(
    actor: AuthenticatedUser,
    menuItemId: string,
    input: MenuOptionGroupCreateInput,
    requestId: string | null,
  ) {
    await this.getMenuItemEntity(menuItemId);
    if (input.isActive)
      throw this.optionInvalid(
        'Create the group inactive until its choices are configured',
      );
    try {
      const group = await this.dataSource.transaction(async (manager) => {
        const created = manager
          .getRepository(MenuOptionGroupEntity)
          .create({ id: randomUUID(), menuItemId, ...input });
        await manager.getRepository(MenuOptionGroupEntity).save(created);
        await this.audit(
          manager,
          actor,
          'menu_option_group.created',
          created.id,
          requestId,
          { menuItemId },
        );
        return created;
      });
      return this.toGroup(group, []);
    } catch (error) {
      this.throwUnique(
        error,
        'OPTION_GROUP_NAME_EXISTS',
        'Option group name is already in use',
      );
      throw error;
    }
  }

  async updateOptionGroup(
    actor: AuthenticatedUser,
    id: string,
    input: MenuOptionGroupUpdateInput,
    requestId: string | null,
  ) {
    const updated = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(MenuOptionGroupEntity);
      const group = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!group) throw this.optionGroupNotFound();
      Object.assign(group, input);
      await repository.save(group);
      await this.assertGroupValid(manager, group);
      await this.audit(
        manager,
        actor,
        'menu_option_group.updated',
        id,
        requestId,
        { fields: Object.keys(input) },
      );
      return group;
    });
    const choices = await this.dataSource
      .getRepository(MenuOptionChoiceEntity)
      .find({
        where: { groupId: id },
        order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
      });
    return this.toGroup(updated, choices);
  }

  async createOptionChoice(
    actor: AuthenticatedUser,
    groupId: string,
    input: MenuOptionChoiceCreateInput,
    requestId: string | null,
  ) {
    try {
      const choice = await this.dataSource.transaction(async (manager) => {
        const group = await manager
          .getRepository(MenuOptionGroupEntity)
          .findOne({
            where: { id: groupId },
            lock: { mode: 'pessimistic_write' },
          });
        if (!group) throw this.optionGroupNotFound();
        const created = manager
          .getRepository(MenuOptionChoiceEntity)
          .create({ id: randomUUID(), groupId, ...input });
        await manager.getRepository(MenuOptionChoiceEntity).save(created);
        await this.assertGroupValid(manager, group);
        await this.audit(
          manager,
          actor,
          'menu_option_choice.created',
          created.id,
          requestId,
          { groupId },
        );
        return created;
      });
      return this.toChoice(choice);
    } catch (error) {
      this.throwUnique(
        error,
        'OPTION_CHOICE_NAME_EXISTS',
        'Option choice name is already in use',
      );
      throw error;
    }
  }

  async updateOptionChoice(
    actor: AuthenticatedUser,
    id: string,
    input: MenuOptionChoiceUpdateInput,
    requestId: string | null,
  ) {
    const choice = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(MenuOptionChoiceEntity);
      const locked = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw this.optionChoiceNotFound();
      Object.assign(locked, input);
      await repository.save(locked);
      const group = await manager
        .getRepository(MenuOptionGroupEntity)
        .findOneBy({ id: locked.groupId });
      if (group) await this.assertGroupValid(manager, group);
      await this.audit(
        manager,
        actor,
        'menu_option_choice.updated',
        id,
        requestId,
        { fields: Object.keys(input) },
      );
      return locked;
    });
    return this.toChoice(choice);
  }

  async createImageUpload(
    actor: AuthenticatedUser,
    menuItemId: string,
    input: ImageUploadInput,
    requestId: string | null,
  ) {
    await this.getMenuItemEntity(menuItemId);
    const storageKey = `menu-images/${menuItemId}/${randomUUID()}.webp`;
    try {
      const uploadUrl = await this.storage.createUploadUrl({
        key: storageKey,
        contentType: 'image/webp',
        expiresInSeconds: 300,
      });
      await this.dataSource
        .getRepository(MenuItemEntity)
        .findOneByOrFail({ id: menuItemId });
      await this.dataSource.transaction(async (manager) => {
        await this.audit(
          manager,
          actor,
          'menu_item.image_upload_issued',
          menuItemId,
          requestId,
          { contentLength: input.contentLength },
        );
      });
      return {
        storageKey,
        uploadUrl,
        method: 'PUT',
        headers: { 'Content-Type': 'image/webp' },
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      };
    } catch (error) {
      if (error instanceof Error && error.message === 'S3_DISABLED')
        throw this.s3Unavailable();
      throw error;
    }
  }

  async confirmImage(
    actor: AuthenticatedUser,
    menuItemId: string,
    input: ImageConfirmInput,
    requestId: string | null,
  ) {
    const prefix = `menu-images/${menuItemId}/`;
    if (
      !input.storageKey.startsWith(prefix) ||
      !input.storageKey.endsWith('.webp')
    )
      throw this.invalidImage();
    await this.getMenuItemEntity(menuItemId);
    try {
      await this.storage.verifyWebpObject(input.storageKey, MAX_IMAGE_BYTES);
    } catch (error) {
      if (error instanceof Error && error.message === 'S3_OBJECT_TOO_LARGE')
        throw new PayloadTooLargeException({
          code: 'MENU_IMAGE_TOO_LARGE',
          message: 'Menu image exceeds 2 MB',
        });
      if (error instanceof Error && error.message === 'S3_DISABLED')
        throw this.s3Unavailable();
      if (
        error instanceof Error &&
        ['S3_CONTENT_TYPE_INVALID', 'S3_MAGIC_BYTES_INVALID'].includes(
          error.message,
        )
      )
        throw new UnsupportedMediaTypeException({
          code: 'MENU_IMAGE_INVALID',
          message: 'Menu image must be a valid WebP object',
        });
      throw new UnsupportedMediaTypeException({
        code: 'MENU_IMAGE_INVALID',
        message: 'Menu image could not be verified',
      });
    }
    const previousKey = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.getRepository(MenuItemEntity).findOne({
        where: { id: menuItemId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw this.menuNotFound();
      const previous = locked.imageStorageKey;
      locked.imageStorageKey = input.storageKey;
      await manager.getRepository(MenuItemEntity).save(locked);
      await this.audit(
        manager,
        actor,
        'menu_item.image_confirmed',
        menuItemId,
        requestId,
        {},
      );
      return previous;
    });
    if (previousKey && previousKey !== input.storageKey)
      void this.storage.deleteObject(previousKey).catch(() => undefined);
    return this.getMenuItem(menuItemId);
  }

  async removeImage(
    actor: AuthenticatedUser,
    menuItemId: string,
    requestId: string | null,
  ) {
    const previousKey = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.getRepository(MenuItemEntity).findOne({
        where: { id: menuItemId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw this.menuNotFound();
      const previous = locked.imageStorageKey;
      if (!previous) return null;
      locked.imageStorageKey = null;
      await manager.getRepository(MenuItemEntity).save(locked);
      await this.audit(
        manager,
        actor,
        'menu_item.image_removed',
        menuItemId,
        requestId,
        {},
      );
      return previous;
    });
    if (!previousKey) return { removed: false };
    void this.storage.deleteObject(previousKey).catch(() => undefined);
    return { removed: true };
  }

  async getPublicCatalog() {
    const config = await this.restaurantService.getConfigEntity();
    const taxRate = await this.restaurantService.getCurrentTaxRate();
    if (!taxRate)
      throw new ServiceUnavailableException({
        code: 'RESTAURANT_NOT_READY',
        message: 'Restaurant tax configuration is not ready',
      });
    const qris = await this.restaurantService.getQrisInstruction(config, 900);
    const categories = await this.dataSource
      .getRepository(CategoryEntity)
      .find({
        where: { isActive: true },
        order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
      });
    const items = categories.length
      ? await this.dataSource.getRepository(MenuItemEntity).find({
          where: {
            categoryId: In(categories.map((category) => category.id)),
            isActive: true,
          },
          order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
        })
      : [];
    const groups = items.length
      ? await this.dataSource.getRepository(MenuOptionGroupEntity).find({
          where: {
            menuItemId: In(items.map((item) => item.id)),
            isActive: true,
          },
          order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
        })
      : [];
    const choices = groups.length
      ? await this.dataSource.getRepository(MenuOptionChoiceEntity).find({
          where: {
            groupId: In(groups.map((group) => group.id)),
            isActive: true,
          },
          order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
        })
      : [];
    const groupsByItem = this.groupBy(groups, (group) => group.menuItemId);
    const choicesByGroup = this.groupBy(choices, (choice) => choice.groupId);
    const itemsByCategory = this.groupBy(items, (item) => item.categoryId);
    const availability = await this.inventoryService.getAvailabilityMap(
      items.map((item) => item.id),
    );
    return {
      generatedAt: new Date().toISOString(),
      restaurantId: config.id,
      restaurantName: config.name,
      city: config.city,
      timezone: config.timezone,
      qrBaseUrl: config.qrBaseUrl,
      priceIncludesTax: false as const,
      paymentMethods: [
        { method: 'cash' as const, enabled: true },
        { method: 'qris' as const, enabled: Boolean(qris) },
      ],
      qris,
      taxRate: {
        rateBps: taxRate.rateBps,
        effectiveFrom: taxRate.effectiveFrom.toISOString(),
      },
      categories: await Promise.all(
        categories.map(async (category) => ({
          ...this.toCategory(category),
          items: await Promise.all(
            (itemsByCategory.get(category.id) ?? []).map((item) =>
              this.toMenuItem(
                item,
                true,
                groupsByItem.get(item.id) ?? [],
                choicesByGroup,
                availability,
                true,
              ),
            ),
          ),
        })),
      ),
    };
  }

  private async toMenuItem(
    item: MenuItemEntity,
    includeOptions: boolean,
    groups?: MenuOptionGroupEntity[],
    choicesByGroup?: Map<string, MenuOptionChoiceEntity[]>,
    availability?: Map<
      string,
      {
        inventoryTracked: boolean;
        inventoryAvailable: boolean | null;
        effectiveAvailable: boolean;
      }
    >,
    publicMode = false,
  ) {
    let optionGroups: ReturnType<CatalogService['toGroup']>[] = [];
    if (includeOptions) {
      const resolvedGroups =
        groups ??
        (await this.dataSource.getRepository(MenuOptionGroupEntity).find({
          where: { menuItemId: item.id },
          order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
        }));
      const resolvedChoicesByGroup =
        choicesByGroup ??
        (resolvedGroups.length
          ? this.groupBy(
              await this.dataSource.getRepository(MenuOptionChoiceEntity).find({
                where: { groupId: In(resolvedGroups.map((group) => group.id)) },
                order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
              }),
              (choice) => choice.groupId,
            )
          : new Map<string, MenuOptionChoiceEntity[]>());
      optionGroups = resolvedGroups.map((group) =>
        this.toGroup(group, resolvedChoicesByGroup.get(group.id) ?? []),
      );
    }
    return {
      ...this.toMenu(item, availability?.get(item.id), publicMode),
      image: await this.imageUrl(item.imageStorageKey),
      optionGroups,
    };
  }

  private async imageUrl(key: string | null) {
    if (!key) return null;
    try {
      return {
        url: await this.storage.createDownloadUrl({
          key,
          expiresInSeconds: DOWNLOAD_TTL_SECONDS,
        }),
        expiresAt: new Date(
          Date.now() + DOWNLOAD_TTL_SECONDS * 1000,
        ).toISOString(),
      };
    } catch {
      return null;
    }
  }

  private toCategory(category: CategoryEntity) {
    return {
      id: category.id,
      name: category.name,
      description: category.description,
      sortOrder: category.sortOrder,
      isActive: category.isActive,
    };
  }
  private toMenu(
    item: MenuItemEntity,
    availability?: {
      inventoryTracked: boolean;
      inventoryAvailable: boolean | null;
      effectiveAvailable: boolean;
    },
    publicMode = false,
  ) {
    const resolved = availability ?? {
      inventoryTracked: false,
      inventoryAvailable: null,
      effectiveAvailable: item.isAvailable,
    };
    return {
      id: item.id,
      categoryId: item.categoryId,
      name: item.name,
      description: item.description,
      price: item.price,
      sortOrder: item.sortOrder,
      isActive: item.isActive,
      isAvailable: publicMode ? resolved.effectiveAvailable : item.isAvailable,
      inventoryTracked: resolved.inventoryTracked,
      inventoryAvailable: resolved.inventoryAvailable,
      effectiveAvailable: resolved.effectiveAvailable,
    };
  }
  private toGroup(
    group: MenuOptionGroupEntity,
    choices: MenuOptionChoiceEntity[],
  ) {
    return {
      id: group.id,
      name: group.name,
      minSelections: group.minSelections,
      maxSelections: group.maxSelections,
      sortOrder: group.sortOrder,
      isActive: group.isActive,
      choices: choices.map((choice) => this.toChoice(choice)),
    };
  }
  private toChoice(choice: MenuOptionChoiceEntity) {
    return {
      id: choice.id,
      name: choice.name,
      priceDelta: choice.priceDelta,
      sortOrder: choice.sortOrder,
      isActive: choice.isActive,
    };
  }

  private async getCategory(id: string) {
    const category = await this.dataSource
      .getRepository(CategoryEntity)
      .findOneBy({ id });
    if (!category) throw this.categoryNotFound();
    return category;
  }
  private async requireCategory(id: string) {
    return this.getCategory(id);
  }
  private async getMenuItemEntity(id: string) {
    const item = await this.dataSource
      .getRepository(MenuItemEntity)
      .findOneBy({ id });
    if (!item) throw this.menuNotFound();
    return item;
  }

  private async itemCounts(ids: string[]) {
    if (!ids.length) return new Map<string, number>();
    const rows = await this.dataSource
      .getRepository(MenuItemEntity)
      .createQueryBuilder('item')
      .select('item.category_id', 'categoryId')
      .addSelect('COUNT(*)', 'count')
      .where('item.category_id IN (:...ids)', { ids })
      .groupBy('item.category_id')
      .getRawMany<{ categoryId: string; count: string }>();
    return new Map(rows.map((row) => [row.categoryId, Number(row.count)]));
  }

  private async assertGroupValid(
    manager: EntityManager,
    group: MenuOptionGroupEntity,
  ) {
    if (!group.isActive) return;
    const count = await manager
      .getRepository(MenuOptionChoiceEntity)
      .count({ where: { groupId: group.id, isActive: true } });
    if (count < group.minSelections || count < group.maxSelections)
      throw this.optionInvalid(
        'Active option group does not have enough active choices',
      );
  }

  private groupBy<T>(values: T[], key: (value: T) => string) {
    const result = new Map<string, T[]>();
    for (const value of values) {
      const group = key(value);
      const list = result.get(group) ?? [];
      list.push(value);
      result.set(group, list);
    }
    return result;
  }
  private async audit(
    manager: EntityManager,
    actor: AuthenticatedUser,
    action: string,
    targetId: string,
    requestId: string | null,
    metadata: Record<string, unknown>,
  ) {
    await this.authService.writeAudit(manager, {
      actorUserId: actor.id,
      action,
      targetType: 'master_data',
      targetId,
      requestId,
      metadata,
    });
  }
  private throwUnique(error: unknown, code: string, message: string): void {
    if (
      error &&
      typeof error === 'object' &&
      'driverError' in error &&
      (error.driverError as { code?: string }).code === '23505'
    )
      throw new ConflictException({ code, message });
  }
  private categoryNotFound() {
    return new NotFoundException({
      code: 'CATEGORY_NOT_FOUND',
      message: 'Category not found',
    });
  }
  private menuNotFound() {
    return new NotFoundException({
      code: 'MENU_ITEM_NOT_FOUND',
      message: 'Menu item not found',
    });
  }
  private optionGroupNotFound() {
    return new NotFoundException({
      code: 'OPTION_GROUP_NOT_FOUND',
      message: 'Option group not found',
    });
  }
  private optionChoiceNotFound() {
    return new NotFoundException({
      code: 'OPTION_CHOICE_NOT_FOUND',
      message: 'Option choice not found',
    });
  }
  private optionInvalid(message: string) {
    return new ConflictException({ code: 'OPTION_SELECTION_INVALID', message });
  }
  private invalidImage() {
    return new UnsupportedMediaTypeException({
      code: 'MENU_IMAGE_INVALID',
      message: 'Menu image must be a WebP object for this menu item',
    });
  }
  private s3Unavailable() {
    return new ServiceUnavailableException({
      code: 'S3_UNAVAILABLE',
      message: 'Image storage is unavailable',
    });
  }
}
