import {
  Injectable,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { S3StorageClient } from '../integrations/s3/s3-storage.client.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { MenuItemEntity } from './entities/menu-item.entity.js';
import { audit } from './catalog-audit.js';
import { invalidImage, menuNotFound, s3Unavailable } from './catalog-errors.js';
import {
  getCategory,
  getMenuItemEntity,
  toMenuItem,
} from './catalog-helpers.js';
import type {
  ImageConfirmInput,
  ImageUploadInput,
  MenuItemCreateInput,
  MenuItemListInput,
  MenuItemUpdateInput,
} from './catalog.schemas.js';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

@Injectable()
export class MenuService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
    private readonly storage: S3StorageClient,
    private readonly inventoryService: InventoryService,
  ) {}

  async listMenuItems(actor: AuthenticatedUser, input: MenuItemListInput) {
    const query = this.dataSource
      .getRepository(MenuItemEntity)
      .createQueryBuilder('item')
      .where('item.tenant_id = :tenantId', { tenantId: actor.tenantId });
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
      actor.tenantId,
      items.map((item) => item.id),
    );
    return new PaginatedResult(
      await Promise.all(
        items.map((item) =>
          toMenuItem(
            this.dataSource,
            this.storage,
            item,
            false,
            undefined,
            undefined,
            availability,
          ),
        ),
      ),
      { page: input.page, limit: input.limit, total },
    );
  }

  async getMenuItem(tenantId: string, id: string) {
    const item = await getMenuItemEntity(this.dataSource, tenantId, id);
    const availability = await this.inventoryService.getAvailabilityMap(
      tenantId,
      [id],
    );
    return toMenuItem(
      this.dataSource,
      this.storage,
      item,
      true,
      undefined,
      undefined,
      availability,
    );
  }

  async createMenuItem(
    actor: AuthenticatedUser,
    input: MenuItemCreateInput,
    requestId: string | null,
  ) {
    await this.requireCategory(actor.tenantId, input.categoryId);
    const item = await this.dataSource.transaction(async (manager) => {
      const created = manager.getRepository(MenuItemEntity).create({
        id: randomUUID(),
        tenantId: actor.tenantId,
        ...input,
        description: input.description ?? null,
        imageStorageKey: null,
      });
      await manager.getRepository(MenuItemEntity).save(created);
      await audit(
        this.authService,
        manager,
        actor,
        'menu_item.created',
        created.id,
        requestId,
        { categoryId: created.categoryId },
      );
      return created;
    });
    return this.getMenuItem(actor.tenantId, item.id);
  }

  async updateMenuItem(
    actor: AuthenticatedUser,
    id: string,
    input: MenuItemUpdateInput,
    requestId: string | null,
  ) {
    if (input.categoryId)
      await this.requireCategory(actor.tenantId, input.categoryId);
    const updated = await this.dataSource.transaction(async (manager) => {
      const item = await manager.getRepository(MenuItemEntity).findOne({
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!item) throw menuNotFound();
      Object.assign(item, input);
      await manager.getRepository(MenuItemEntity).save(item);
      await audit(
        this.authService,
        manager,
        actor,
        'menu_item.updated',
        id,
        requestId,
        {
          fields: Object.keys(input),
        },
      );
      return item;
    });
    return this.getMenuItem(actor.tenantId, updated.id);
  }

  async createImageUpload(
    actor: AuthenticatedUser,
    menuItemId: string,
    input: ImageUploadInput,
    requestId: string | null,
  ) {
    await getMenuItemEntity(this.dataSource, actor.tenantId, menuItemId);
    const storageKey = `tenants/${actor.tenantId}/menu-images/${menuItemId}/${randomUUID()}.webp`;
    try {
      const uploadUrl = await this.storage.createUploadUrl({
        key: storageKey,
        contentType: 'image/webp',
        expiresInSeconds: 300,
      });
      await this.dataSource
        .getRepository(MenuItemEntity)
        .findOneByOrFail({ tenantId: actor.tenantId, id: menuItemId });
      await this.dataSource.transaction(async (manager) => {
        await audit(
          this.authService,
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
        throw s3Unavailable();
      throw error;
    }
  }

  async confirmImage(
    actor: AuthenticatedUser,
    menuItemId: string,
    input: ImageConfirmInput,
    requestId: string | null,
  ) {
    const prefix = `tenants/${actor.tenantId}/menu-images/${menuItemId}/`;
    if (
      !input.storageKey.startsWith(prefix) ||
      !input.storageKey.endsWith('.webp')
    )
      throw invalidImage();
    await getMenuItemEntity(this.dataSource, actor.tenantId, menuItemId);
    try {
      await this.storage.verifyWebpObject(input.storageKey, MAX_IMAGE_BYTES);
    } catch (error) {
      if (error instanceof Error && error.message === 'S3_OBJECT_TOO_LARGE')
        throw new PayloadTooLargeException({
          code: 'MENU_IMAGE_TOO_LARGE',
          message: 'Ukuran gambar menu melebihi 2 MB',
        });
      if (error instanceof Error && error.message === 'S3_DISABLED')
        throw s3Unavailable();
      if (
        error instanceof Error &&
        ['S3_CONTENT_TYPE_INVALID', 'S3_MAGIC_BYTES_INVALID'].includes(
          error.message,
        )
      )
        throw new UnsupportedMediaTypeException({
          code: 'MENU_IMAGE_INVALID',
          message: 'Gambar menu harus berupa file WebP yang valid',
        });
      throw new UnsupportedMediaTypeException({
        code: 'MENU_IMAGE_INVALID',
        message: 'Gambar menu tidak dapat diverifikasi',
      });
    }
    const previousKey = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.getRepository(MenuItemEntity).findOne({
        where: { tenantId: actor.tenantId, id: menuItemId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw menuNotFound();
      const previous = locked.imageStorageKey;
      locked.imageStorageKey = input.storageKey;
      await manager.getRepository(MenuItemEntity).save(locked);
      await audit(
        this.authService,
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
    return this.getMenuItem(actor.tenantId, menuItemId);
  }

  async removeImage(
    actor: AuthenticatedUser,
    menuItemId: string,
    requestId: string | null,
  ) {
    const previousKey = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.getRepository(MenuItemEntity).findOne({
        where: { tenantId: actor.tenantId, id: menuItemId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw menuNotFound();
      const previous = locked.imageStorageKey;
      if (!previous) return null;
      locked.imageStorageKey = null;
      await manager.getRepository(MenuItemEntity).save(locked);
      await audit(
        this.authService,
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

  private async requireCategory(tenantId: string, id: string) {
    return getCategory(this.dataSource, tenantId, id);
  }
}
