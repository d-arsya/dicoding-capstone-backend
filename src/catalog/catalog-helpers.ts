import { In, type DataSource } from 'typeorm';
import type { S3StorageClient } from '../integrations/s3/s3-storage.client.js';
import { categoryNotFound, menuNotFound } from './catalog-errors.js';
import { groupBy, toGroup, toMenu } from './catalog-mappers.js';
import { CategoryEntity } from './entities/category.entity.js';
import { MenuItemEntity } from './entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from './entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from './entities/menu-option-group.entity.js';

const DOWNLOAD_TTL_SECONDS = 900;

export async function toMenuItem(
  dataSource: DataSource,
  storage: S3StorageClient,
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
  let optionGroups: ReturnType<typeof toGroup>[] = [];
  if (includeOptions) {
    const resolvedGroups =
      groups ??
      (await dataSource.getRepository(MenuOptionGroupEntity).find({
        where: { tenantId: item.tenantId, menuItemId: item.id },
        order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
      }));
    const resolvedChoicesByGroup =
      choicesByGroup ??
      (resolvedGroups.length
        ? groupBy(
            await dataSource.getRepository(MenuOptionChoiceEntity).find({
              where: {
                tenantId: item.tenantId,
                groupId: In(resolvedGroups.map((group) => group.id)),
              },
              order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
            }),
            (choice) => choice.groupId,
          )
        : new Map<string, MenuOptionChoiceEntity[]>());
    optionGroups = resolvedGroups.map((group) =>
      toGroup(group, resolvedChoicesByGroup.get(group.id) ?? []),
    );
  }
  return {
    ...toMenu(item, availability?.get(item.id), publicMode),
    image: await imageUrl(storage, item.imageStorageKey),
    optionGroups,
  };
}

async function imageUrl(storage: S3StorageClient, key: string | null) {
  if (!key) return null;
  try {
    return {
      url: await storage.createDownloadUrl({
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

export async function getCategory(
  dataSource: DataSource,
  tenantId: string,
  id: string,
) {
  const category = await dataSource
    .getRepository(CategoryEntity)
    .findOneBy({ tenantId, id });
  if (!category) throw categoryNotFound();
  return category;
}
export async function getMenuItemEntity(
  dataSource: DataSource,
  tenantId: string,
  id: string,
) {
  const item = await dataSource
    .getRepository(MenuItemEntity)
    .findOneBy({ tenantId, id });
  if (!item) throw menuNotFound();
  return item;
}
