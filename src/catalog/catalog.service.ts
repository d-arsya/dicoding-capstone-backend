import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { S3StorageClient } from '../integrations/s3/s3-storage.client.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CategoryEntity } from './entities/category.entity.js';
import { MenuItemEntity } from './entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from './entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from './entities/menu-option-group.entity.js';
import { RestaurantTableEntity } from '../tables/entities/restaurant-table.entity.js';
import { toMenuItem } from './catalog-helpers.js';
import { groupBy, toCategory } from './catalog-mappers.js';
import { QrisMode } from '../restaurant/entities/restaurant-config.entity.js';
import { QRIS_MDR_RATE_BPS } from '../orders/qris-mdr.js';

@Injectable()
export class CatalogService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
    private readonly storage: S3StorageClient,
    private readonly inventoryService: InventoryService,
  ) {}

  async getPublicCatalog(tableToken: string) {
    const table = await this.dataSource
      .getRepository(RestaurantTableEntity)
      .findOne({ where: { qrToken: tableToken, isActive: true } });
    if (!table)
      throw new NotFoundException({
        code: 'TABLE_NOT_FOUND',
        message: 'Meja tidak ditemukan',
      });
    const tenantId = table.tenantId;
    const config = await this.restaurantService.getConfigEntity(tenantId);
    const taxRate = await this.restaurantService.getCurrentTaxRate(tenantId);
    if (!taxRate)
      throw new ServiceUnavailableException({
        code: 'RESTAURANT_NOT_READY',
        message: 'Konfigurasi pajak restoran belum siap',
      });
    const qris =
      config.qrisMode === QrisMode.MANUAL_PROOF
        ? await this.restaurantService.getQrisInstruction(config, 900)
        : null;
    const qrisEnabled = this.restaurantService.isQrisEnabled(config);
    const {
      categories,
      itemsByCategory,
      groupsByItem,
      choicesByGroup,
      availability,
    } = await this.loadPublicMenu(tenantId);
    return {
      generatedAt: new Date().toISOString(),
      restaurantId: config.id,
      restaurantName: config.name,
      city: config.city,
      timezone: config.timezone,
      qrBaseUrl: config.qrBaseUrl,
      priceIncludesTax: false as const,
      paymentMethods: [
        {
          method: 'cash' as const,
          enabled: true,
          qrisMode: null,
          mdrHandling: null,
          mdrRateBps: 0,
        },
        {
          method: 'qris' as const,
          enabled: qrisEnabled,
          qrisMode: config.qrisMode,
          mdrHandling:
            config.qrisMode === QrisMode.MIDTRANS
              ? config.qrisMdrHandling
              : null,
          mdrRateBps:
            config.qrisMode === QrisMode.MIDTRANS ? QRIS_MDR_RATE_BPS : 0,
        },
      ],
      qris,
      taxRate: {
        rateBps: taxRate.rateBps,
        effectiveFrom: taxRate.effectiveFrom.toISOString(),
      },
      categories: await Promise.all(
        categories.map(async (category) => ({
          ...toCategory(category),
          items: await Promise.all(
            (itemsByCategory.get(category.id) ?? []).map((item) =>
              toMenuItem(
                this.dataSource,
                this.storage,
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

  async getCashierCatalog(tenantId: string) {
    const table = await this.dataSource
      .getRepository(RestaurantTableEntity)
      .findOne({
        where: { tenantId, isActive: true },
        order: { sortOrder: 'ASC', id: 'ASC' },
      });
    if (!table)
      throw new NotFoundException({
        code: 'TABLE_NOT_FOUND',
        message: 'Tidak ada meja aktif',
      });
    return this.getPublicCatalog(table.qrToken);
  }

  /**
   * Katalog ringkas untuk konteks chatbot: hanya menu aktif, tanpa gambar
   * (presigned URL tidak dibutuhkan model) dan tanpa field internal inventory.
   */
  async getChatbotMenu(tenantId: string) {
    const {
      categories,
      itemsByCategory,
      groupsByItem,
      choicesByGroup,
      availability,
    } = await this.loadPublicMenu(tenantId);
    return categories.map((category) => ({
      id: category.id,
      name: category.name,
      items: (itemsByCategory.get(category.id) ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        price: item.price,
        effectiveAvailable:
          availability.get(item.id)?.effectiveAvailable ?? item.isAvailable,
        optionGroups: (groupsByItem.get(item.id) ?? []).map((group) => ({
          id: group.id,
          name: group.name,
          minSelections: group.minSelections,
          maxSelections: group.maxSelections,
          choices: (choicesByGroup.get(group.id) ?? []).map((choice) => ({
            id: choice.id,
            name: choice.name,
            priceDelta: choice.priceDelta,
          })),
        })),
      })),
    }));
  }

  private async loadPublicMenu(tenantId: string) {
    const categories = await this.dataSource
      .getRepository(CategoryEntity)
      .find({
        where: { tenantId, isActive: true },
        order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
      });
    const items = categories.length
      ? await this.dataSource.getRepository(MenuItemEntity).find({
          where: {
            categoryId: In(categories.map((category) => category.id)),
            tenantId,
            isActive: true,
          },
          order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
        })
      : [];
    const groups = items.length
      ? await this.dataSource.getRepository(MenuOptionGroupEntity).find({
          where: {
            menuItemId: In(items.map((item) => item.id)),
            tenantId,
            isActive: true,
          },
          order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
        })
      : [];
    const choices = groups.length
      ? await this.dataSource.getRepository(MenuOptionChoiceEntity).find({
          where: {
            groupId: In(groups.map((group) => group.id)),
            tenantId,
            isActive: true,
          },
          order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
        })
      : [];
    const groupsByItem = groupBy(groups, (group) => group.menuItemId);
    const choicesByGroup = groupBy(choices, (choice) => choice.groupId);
    const itemsByCategory = groupBy(items, (item) => item.categoryId);
    const availability = await this.inventoryService.getAvailabilityMap(
      tenantId,
      items.map((item) => item.id),
    );
    return {
      categories,
      itemsByCategory,
      groupsByItem,
      choicesByGroup,
      availability,
    };
  }
}
