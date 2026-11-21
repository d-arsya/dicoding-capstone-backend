import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, In, type EntityManager } from 'typeorm';
import { CategoryEntity } from '../catalog/entities/category.entity.js';
import { MenuItemEntity } from '../catalog/entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from '../catalog/entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from '../catalog/entities/menu-option-group.entity.js';
import { OutboxService } from '../integrations/outbox.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import { PaymentStatusHistoryEntity } from './entities/payment-status-history.entity.js';
import {
  OrderEntity,
  OrderPaymentStatus,
  OrderStatus,
} from './entities/order.entity.js';
import {
  OrderHistoryActor,
  OrderStatusHistoryEntity,
} from './entities/order-status-history.entity.js';
import type { CreateOrderInput } from './order.schemas.js';
import { toSafeNumber, type ItemSnapshot } from './order-mappers.js';

@Injectable()
export class OrdersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly outbox: OutboxService,
  ) {}

  async expireDueOrdersOutsideTransaction(
    tenantId: string | undefined,
    requestId: string | null,
    orderId?: string,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const now = new Date();
      await this.expireDueOrders(
        manager,
        now,
        tenantId,
        undefined,
        requestId,
        orderId,
      );
      await manager
        .getRepository(IdempotencyRecordEntity)
        .createQueryBuilder()
        .delete()
        .where('expires_at <= :now', { now })
        .execute();
    });
  }

  async expireDueOrders(
    manager: EntityManager,
    now: Date,
    tenantId?: string,
    tableId?: string,
    requestId: string | null = null,
    orderId?: string,
  ): Promise<number> {
    const query = manager
      .getRepository(OrderEntity)
      .createQueryBuilder('order')
      .where('order.status = :status', { status: OrderStatus.PENDING_PAYMENT })
      .andWhere('order.payment_status <> :verification', {
        verification: OrderPaymentStatus.PENDING_VERIFICATION,
      })
      .andWhere('order.expires_at <= :now', { now })
      .orderBy('order.expires_at', 'ASC')
      .addOrderBy('order.id', 'ASC')
      .take(orderId ? 1 : 100)
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked');
    if (tenantId) query.andWhere('order.tenant_id = :tenantId', { tenantId });
    if (tableId) query.andWhere('order.table_id = :tableId', { tableId });
    if (orderId) query.andWhere('order.id = :orderId', { orderId });
    const due = await query.getMany();
    for (const order of due) {
      order.status = OrderStatus.EXPIRED;
      order.paymentStatus = OrderPaymentStatus.EXPIRED;
      const payment = await manager.getRepository(PaymentEntity).findOne({
        where: { tenantId: order.tenantId, orderId: order.id },
        lock: { mode: 'pessimistic_write' },
      });
      await manager.getRepository(OrderEntity).save(order);
      if (payment && payment.status !== OrderPaymentStatus.EXPIRED) {
        const previousPaymentStatus = payment.status;
        payment.status = OrderPaymentStatus.EXPIRED;
        await manager.getRepository(PaymentEntity).save(payment);
        await manager.getRepository(PaymentStatusHistoryEntity).save({
          id: randomUUID(),
          tenantId: order.tenantId,
          paymentId: payment.id,
          fromStatus: previousPaymentStatus,
          toStatus: OrderPaymentStatus.EXPIRED,
          actorKind: 'system',
          actorUserId: null,
          reason: 'payment_timeout',
          requestId,
        });
      }
      await manager.getRepository(OrderStatusHistoryEntity).save({
        id: randomUUID(),
        tenantId: order.tenantId,
        orderId: order.id,
        fromStatus: OrderStatus.PENDING_PAYMENT,
        toStatus: OrderStatus.EXPIRED,
        actorKind: OrderHistoryActor.SYSTEM,
        actorUserId: null,
        reason: 'payment_timeout',
        requestId,
      });
      await this.outbox.enqueueOrderEvent(manager, {
        tenantId: order.tenantId,
        orderId: order.id,
        eventType: 'order.expired',
        updatedAt: order.updatedAt,
      });
    }
    return due.length;
  }

  async buildItemSnapshots(
    manager: EntityManager,
    tenantId: string,
    input: CreateOrderInput,
  ): Promise<ItemSnapshot[]> {
    const menuIds = [...new Set(input.items.map((item) => item.menuItemId))];
    const choiceIds = [
      ...new Set(input.items.flatMap((item) => item.optionChoiceIds)),
    ];
    const menus = await manager.getRepository(MenuItemEntity).find({
      where: { tenantId, id: In(menuIds) },
      lock: { mode: 'pessimistic_read' },
    });
    const categories = await manager.getRepository(CategoryEntity).find({
      where: {
        tenantId,
        id: In([...new Set(menus.map((menu) => menu.categoryId))]),
      },
      lock: { mode: 'pessimistic_read' },
    });
    const categoryMap = new Map(
      categories.map((category) => [category.id, category]),
    );
    const menuMap = new Map(menus.map((menu) => [menu.id, menu]));
    const groups = await manager.getRepository(MenuOptionGroupEntity).find({
      where: { tenantId, menuItemId: In(menuIds), isActive: true },
      order: { sortOrder: 'ASC', id: 'ASC' },
      lock: { mode: 'pessimistic_read' },
    });
    const choices = await manager.getRepository(MenuOptionChoiceEntity).find({
      where: { tenantId, id: In(choiceIds), isActive: true },
      order: { sortOrder: 'ASC', id: 'ASC' },
      lock: { mode: 'pessimistic_read' },
    });
    const groupsByMenu = new Map<string, MenuOptionGroupEntity[]>();
    for (const group of groups)
      groupsByMenu.set(group.menuItemId, [
        ...(groupsByMenu.get(group.menuItemId) ?? []),
        group,
      ]);
    const choicesById = new Map(choices.map((choice) => [choice.id, choice]));
    const groupById = new Map(groups.map((group) => [group.id, group]));
    const result: ItemSnapshot[] = [];
    for (const item of input.items) {
      const menu = menuMap.get(item.menuItemId);
      if (
        !menu ||
        !menu.isActive ||
        !menu.isAvailable ||
        !categoryMap.get(menu.categoryId)?.isActive
      ) {
        throw new ConflictException({
          code: 'MENU_ITEM_UNAVAILABLE',
          message: 'Menu sedang tidak tersedia',
        });
      }
      if (new Set(item.optionChoiceIds).size !== item.optionChoiceIds.length) {
        throw new ConflictException({
          code: 'OPTION_SELECTION_INVALID',
          message: 'Pilihan opsi tidak boleh duplikat',
        });
      }
      const menuGroups = groupsByMenu.get(menu.id) ?? [];
      const selectedByGroup = new Map<string, MenuOptionChoiceEntity[]>();
      for (const choiceId of item.optionChoiceIds) {
        const choice = choicesById.get(choiceId);
        const group = choice ? groupById.get(choice.groupId) : undefined;
        if (!choice || !group || group.menuItemId !== menu.id) {
          throw new ConflictException({
            code: 'OPTION_SELECTION_INVALID',
            message: 'Pilihan opsi tidak valid untuk menu ini',
          });
        }
        selectedByGroup.set(choice.groupId, [
          ...(selectedByGroup.get(choice.groupId) ?? []),
          choice,
        ]);
      }
      for (const group of menuGroups) {
        const count = selectedByGroup.get(group.id)?.length ?? 0;
        if (count < group.minSelections || count > group.maxSelections) {
          throw new ConflictException({
            code: 'OPTION_SELECTION_INVALID',
            message: 'Jumlah pilihan opsi tidak valid',
          });
        }
      }
      const selectedChoices = item.optionChoiceIds.map((id) =>
        choicesById.get(id)!,
      );
      const optionDelta = selectedChoices.reduce(
        (sum, choice) => sum + BigInt(choice.priceDelta),
        0n,
      );
      const lineTotal =
        (BigInt(menu.price) + optionDelta) * BigInt(item.quantity);
      const inventory = await this.inventoryService.resolveMenuRequirements(
        manager,
        tenantId,
        menu.id,
        item.optionChoiceIds,
        item.quantity,
      );
      result.push({
        id: randomUUID(),
        menuItemId: menu.id,
        menuName: menu.name,
        unitPrice: menu.price,
        optionPriceDelta: toSafeNumber(optionDelta),
        quantity: item.quantity,
        lineTotal: toSafeNumber(lineTotal),
        note: item.note ?? null,
        options: selectedChoices.map((choice) => {
          const group = groupById.get(choice.groupId)!;
          return {
            id: randomUUID(),
            groupName: group.name,
            choiceName: choice.name,
            priceDelta: choice.priceDelta,
            optionGroupId: group.id,
            optionChoiceId: choice.id,
          };
        }),
        inventoryRequirements: inventory.requirements,
        inventoryRevision: inventory.revision,
        inventoryTracked: inventory.tracked,
      });
    }
    await this.inventoryService.assertCartStock(
      manager,
      tenantId,
      result.flatMap((snapshot) => snapshot.inventoryRequirements),
    );
    return result;
  }
}
