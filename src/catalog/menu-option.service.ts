import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { MenuOptionChoiceEntity } from './entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from './entities/menu-option-group.entity.js';
import { audit } from './catalog-audit.js';
import {
  optionChoiceNotFound,
  optionGroupNotFound,
  optionInvalid,
  throwUnique,
} from './catalog-errors.js';
import { getMenuItemEntity } from './catalog-helpers.js';
import { toChoice, toGroup } from './catalog-mappers.js';
import type {
  MenuOptionChoiceCreateInput,
  MenuOptionChoiceUpdateInput,
  MenuOptionGroupCreateInput,
  MenuOptionGroupUpdateInput,
} from './catalog.schemas.js';

@Injectable()
export class MenuOptionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
  ) {}

  async createOptionGroup(
    actor: AuthenticatedUser,
    menuItemId: string,
    input: MenuOptionGroupCreateInput,
    requestId: string | null,
  ) {
    await getMenuItemEntity(this.dataSource, actor.tenantId, menuItemId);
    if (input.isActive)
      throw optionInvalid(
        'Buat grup dalam keadaan nonaktif sampai pilihannya diatur',
      );
    try {
      const group = await this.dataSource.transaction(async (manager) => {
        const created = manager.getRepository(MenuOptionGroupEntity).create({
          id: randomUUID(),
          tenantId: actor.tenantId,
          menuItemId,
          ...input,
        });
        await manager.getRepository(MenuOptionGroupEntity).save(created);
        await audit(
          this.authService,
          manager,
          actor,
          'menu_option_group.created',
          created.id,
          requestId,
          { menuItemId },
        );
        return created;
      });
      return toGroup(group, []);
    } catch (error) {
      throwUnique(
        error,
        'OPTION_GROUP_NAME_EXISTS',
        'Nama grup opsi sudah digunakan',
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
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!group) throw optionGroupNotFound();
      Object.assign(group, input);
      await repository.save(group);
      await this.assertGroupValid(manager, group);
      await audit(
        this.authService,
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
        where: { tenantId: actor.tenantId, groupId: id },
        order: { sortOrder: 'ASC', name: 'ASC', id: 'ASC' },
      });
    return toGroup(updated, choices);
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
            where: { tenantId: actor.tenantId, id: groupId },
            lock: { mode: 'pessimistic_write' },
          });
        if (!group) throw optionGroupNotFound();
        const created = manager.getRepository(MenuOptionChoiceEntity).create({
          id: randomUUID(),
          tenantId: actor.tenantId,
          groupId,
          ...input,
        });
        await manager.getRepository(MenuOptionChoiceEntity).save(created);
        await this.assertGroupValid(manager, group);
        await audit(
          this.authService,
          manager,
          actor,
          'menu_option_choice.created',
          created.id,
          requestId,
          { groupId },
        );
        return created;
      });
      return toChoice(choice);
    } catch (error) {
      throwUnique(
        error,
        'OPTION_CHOICE_NAME_EXISTS',
        'Nama pilihan opsi sudah digunakan',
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
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw optionChoiceNotFound();
      Object.assign(locked, input);
      await repository.save(locked);
      const group = await manager
        .getRepository(MenuOptionGroupEntity)
        .findOneBy({ tenantId: actor.tenantId, id: locked.groupId });
      if (group) await this.assertGroupValid(manager, group);
      await audit(
        this.authService,
        manager,
        actor,
        'menu_option_choice.updated',
        id,
        requestId,
        { fields: Object.keys(input) },
      );
      return locked;
    });
    return toChoice(choice);
  }

  private async assertGroupValid(
    manager: EntityManager,
    group: MenuOptionGroupEntity,
  ) {
    if (!group.isActive) return;
    const count = await manager.getRepository(MenuOptionChoiceEntity).count({
      where: {
        tenantId: group.tenantId,
        groupId: group.id,
        isActive: true,
      },
    });
    if (count < group.minSelections || count < group.maxSelections)
      throw optionInvalid('Grup opsi aktif belum memiliki cukup pilihan aktif');
  }
}
