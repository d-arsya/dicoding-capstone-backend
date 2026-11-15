import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  DataSource,
  In,
  type EntityManager,
  type SelectQueryBuilder,
} from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { CategoryEntity } from '../catalog/entities/category.entity.js';
import { MenuItemEntity } from '../catalog/entities/menu-item.entity.js';
import { MenuOptionChoiceEntity } from '../catalog/entities/menu-option-choice.entity.js';
import { MenuOptionGroupEntity } from '../catalog/entities/menu-option-group.entity.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { TaxRateEntity } from '../restaurant/entities/tax-rate.entity.js';
import { RestaurantTableEntity } from '../tables/entities/restaurant-table.entity.js';
import { OutboxService } from '../integrations/outbox.service.js';
import {
  InventoryService,
  type InventoryRequirement,
} from '../inventory/inventory.service.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import { InvoiceCounterEntity } from './entities/invoice-counter.entity.js';
import { PaymentEntity } from './entities/payment.entity.js';
import { PaymentProofAttemptEntity } from './entities/payment-proof-attempt.entity.js';
import { PaymentStatusHistoryEntity } from './entities/payment-status-history.entity.js';
import { InventoryShortageEntity } from '../inventory/entities/inventory-shortage.entity.js';
import {
  OrderEntity,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
} from './entities/order.entity.js';
import { OrderItemOptionEntity } from './entities/order-item-option.entity.js';
import { OrderItemEntity } from './entities/order-item.entity.js';
import {
  OrderHistoryActor,
  OrderStatusHistoryEntity,
} from './entities/order-status-history.entity.js';
import type { CreateOrderInput, OrderListInput } from './order.schemas.js';
import { roundHalfUp } from './order-calculation.js';

const ORDER_CREATE_OPERATION = 'public.order.create';
const IDEMPOTENCY_RETENTION_MS = 24 * 60 * 60 * 1000;
const QRIS_URL_TTL_SECONDS = 900;

interface ItemSnapshot {
  id: string;
  menuItemId: string;
  menuName: string;
  unitPrice: number;
  optionPriceDelta: number;
  quantity: number;
  lineTotal: number;
  note: string | null;
  options: Array<{
    id: string;
    groupName: string;
    choiceName: string;
    priceDelta: number;
    optionGroupId: string;
    optionChoiceId: string;
  }>;
  inventoryRequirements: InventoryRequirement[];
  inventoryRevision: number | null;
  inventoryTracked: boolean;
}

interface OrderData {
  id: string;
  trackingToken: string;
  invoiceNumber: string;
  tableId: string;
  tableCode: string;
  tableName: string;
  status: OrderStatus;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  subtotal: number;
  taxRateBps: number;
  taxAmount: number;
  grandTotal: number;
  expiresAt: string;
  createdAt: string;
  items: ItemSnapshot[];
  qris: {
    qrisUrl: string;
    expiresAt: string;
    payload: string;
  } | null;
  actualHpp: number | null;
  hppComplete: boolean | null;
  proofAttempts: Array<{
    id: string;
    attemptNumber: number;
    status: string;
    rejectionCode: string | null;
    rejectionNote: string | null;
    submittedAt: string;
  }>;
  canResubmitPaymentProof: boolean;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
    private readonly authService: AuthService,
    private readonly inventoryService: InventoryService,
    private readonly outbox: OutboxService,
  ) {}

  async createPublicOrder(
    tableToken: string,
    input: CreateOrderInput,
    idempotencyKey: string | undefined,
    requestId: string | null,
  ): Promise<{ data: OrderData; replay: boolean }> {
    const key = this.validateIdempotencyKey(idempotencyKey);
    const requestHash = this.hashRequest(input);
    return this.dataSource.transaction(async (manager) => {
      const table = await manager.getRepository(RestaurantTableEntity).findOne({
        where: { qrToken: tableToken, isActive: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!table) throw this.tableNotFound();

      const existing = await manager
        .getRepository(IdempotencyRecordEntity)
        .findOne({
          where: {
            tenantId: table.tenantId,
            scopeType: 'table',
            scopeId: table.id,
            operation: ORDER_CREATE_OPERATION,
            idempotencyKey: key,
          },
        });
      if (existing && existing.expiresAt.getTime() > Date.now()) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'Idempotency key was used with a different request',
          });
        }
        return {
          data: existing.responseBody as unknown as OrderData,
          replay: true,
        };
      }
      if (existing) {
        await manager.getRepository(IdempotencyRecordEntity).remove(existing);
      }

      const now = new Date();
      await this.expireDueOrders(
        manager,
        now,
        table.tenantId,
        table.id,
        requestId,
      );
      const pendingCount = await manager.getRepository(OrderEntity).count({
        where: {
          tenantId: table.tenantId,
          tableId: table.id,
          status: OrderStatus.PENDING_PAYMENT,
        },
      });
      if (pendingCount >= 3) throw this.pendingLimit();

      const config = await manager
        .getRepository(RestaurantConfigEntity)
        .findOne({
          where: { id: table.tenantId },
          lock: { mode: 'pessimistic_read' },
        });
      if (!config) throw this.restaurantNotReady();
      const taxRate = await manager
        .getRepository(TaxRateEntity)
        .createQueryBuilder('rate')
        .where('rate.tenant_id = :tenantId', { tenantId: table.tenantId })
        .andWhere('rate.effective_from <= :now', { now })
        .andWhere('rate.cancelled_at IS NULL')
        .orderBy('rate.effective_from', 'DESC')
        .addOrderBy('rate.id', 'DESC')
        .getOne();
      if (!taxRate) throw this.restaurantNotReady();

      const snapshots = await this.buildItemSnapshots(
        manager,
        table.tenantId,
        input,
      );
      const subtotal = snapshots.reduce(
        (total, item) => total + BigInt(item.lineTotal),
        0n,
      );
      const taxAmount = roundHalfUp(subtotal, BigInt(taxRate.rateBps));
      const grandTotal = subtotal + taxAmount;
      const subtotalNumber = this.toSafeNumber(subtotal);
      const taxNumber = this.toSafeNumber(taxAmount);
      const grandTotalNumber = this.toSafeNumber(grandTotal);
      const invoiceDate = formatLocalDate(now, config.timezone);
      const invoiceNumber = await this.nextInvoiceNumber(
        manager,
        table.tenantId,
        invoiceDate,
      );
      const publicToken = randomBytes(32).toString('base64url');
      const paymentMethod = input.paymentMethod as OrderPaymentMethod;
      const paymentStatus =
        paymentMethod === OrderPaymentMethod.QRIS
          ? OrderPaymentStatus.PENDING_PROOF
          : OrderPaymentStatus.PENDING_PAYMENT;
      let qris = null;
      if (paymentMethod === OrderPaymentMethod.QRIS) {
        qris = await this.restaurantService.getQrisInstruction(
          config,
          QRIS_URL_TTL_SECONDS,
        );
        if (!qris) throw this.qrisUnavailable();
      }

      const order = manager.getRepository(OrderEntity).create({
        id: randomUUID(),
        tenantId: table.tenantId,
        tableId: table.id,
        tableCodeSnapshot: table.code,
        tableNameSnapshot: table.name,
        publicToken,
        customerName: input.customerName ?? null,
        customerPhone: input.customerPhone,
        status: OrderStatus.PENDING_PAYMENT,
        paymentMethod,
        paymentStatus,
        invoiceDate,
        invoiceNumber,
        subtotal: subtotalNumber,
        taxRateBps: taxRate.rateBps,
        taxAmount: taxNumber,
        grandTotal: grandTotalNumber,
        actualHpp: null,
        hppComplete: null,
        paidAt: null,
        paidBy: null,
        expiresAt: new Date(now.getTime() + config.orderExpiryMinutes * 60_000),
      });
      await manager.getRepository(OrderEntity).save(order);
      const payment = manager.getRepository(PaymentEntity).create({
        id: randomUUID(),
        tenantId: table.tenantId,
        orderId: order.id,
        method: paymentMethod,
        status: paymentStatus,
        amount: grandTotalNumber,
        verifiedBy: null,
        verifiedAt: null,
        externalVerificationConfirmed: false,
        externalReference: null,
      });
      await manager.getRepository(PaymentEntity).save(payment);
      await manager.getRepository(PaymentStatusHistoryEntity).save({
        id: randomUUID(),
        tenantId: table.tenantId,
        paymentId: payment.id,
        fromStatus: null,
        toStatus: paymentStatus,
        actorKind: 'customer',
        actorUserId: null,
        reason: 'order_created',
        requestId,
      });

      for (const [index, snapshot] of snapshots.entries()) {
        await manager.getRepository(OrderItemEntity).save(
          manager.getRepository(OrderItemEntity).create({
            id: snapshot.id,
            tenantId: table.tenantId,
            orderId: order.id,
            menuItemId: snapshot.menuItemId,
            menuNameSnapshot: snapshot.menuName,
            unitPrice: snapshot.unitPrice,
            optionPriceDelta: snapshot.optionPriceDelta,
            quantity: snapshot.quantity,
            lineTotal: snapshot.lineTotal,
            note: snapshot.note,
            sortOrder: index,
            inventoryTracked: snapshot.inventoryTracked,
            actualHpp: null,
            hppComplete: null,
          }),
        );
        await this.inventoryService.saveOrderRequirementSnapshots(
          manager,
          table.tenantId,
          snapshot.id,
          {
            tracked: snapshot.inventoryTracked,
            revision: snapshot.inventoryRevision,
            requirements: snapshot.inventoryRequirements,
          },
        );
        if (snapshot.options.length > 0) {
          await manager.getRepository(OrderItemOptionEntity).save(
            snapshot.options.map((option, optionIndex) =>
              manager.getRepository(OrderItemOptionEntity).create({
                id: option.id,
                tenantId: table.tenantId,
                orderItemId: snapshot.id,
                optionGroupId: option.optionGroupId,
                optionChoiceId: option.optionChoiceId,
                groupNameSnapshot: option.groupName,
                choiceNameSnapshot: option.choiceName,
                priceDelta: option.priceDelta,
                sortOrder: optionIndex,
              }),
            ),
          );
        }
      }

      await manager.getRepository(OrderStatusHistoryEntity).save({
        id: randomUUID(),
        tenantId: table.tenantId,
        orderId: order.id,
        fromStatus: null,
        toStatus: OrderStatus.PENDING_PAYMENT,
        actorKind: OrderHistoryActor.CUSTOMER,
        actorUserId: null,
        reason: null,
        requestId,
      });
      await this.authService.writeAudit(manager, {
        tenantId: table.tenantId,
        action: 'order.created',
        targetType: 'order',
        targetId: order.id,
        requestId,
        metadata: {
          tableCode: table.code,
          invoiceNumber,
          paymentMethod,
          subtotal: subtotalNumber,
          taxAmount: taxNumber,
          grandTotal: grandTotalNumber,
          itemCount: snapshots.length,
        },
      });
      await this.outbox.enqueueOrderEvent(manager, {
        tenantId: table.tenantId,
        orderId: order.id,
        eventType: 'order.created',
        updatedAt: order.updatedAt,
      });

      const data = this.toOrderData(order, snapshots, qris);
      await manager.getRepository(IdempotencyRecordEntity).save({
        id: randomUUID(),
        tenantId: table.tenantId,
        scopeType: 'table',
        scopeId: table.id,
        operation: ORDER_CREATE_OPERATION,
        idempotencyKey: key,
        requestHash,
        resourceId: order.id,
        responseStatus: 201,
        responseBody: data as unknown as Record<string, unknown>,
        expiresAt: new Date(now.getTime() + IDEMPOTENCY_RETENTION_MS),
      });
      return { data, replay: false };
    });
  }

  async getPublicOrder(
    token: string,
    requestId: string | null,
  ): Promise<OrderData> {
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.getRepository(OrderEntity).findOne({
        where: { publicToken: token },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw this.orderNotFound();
      await this.restaurantService.getConfigEntity(order.tenantId);
      await this.expireDueOrders(
        manager,
        new Date(),
        order.tenantId,
        undefined,
        requestId,
        order.id,
      );
      const refreshed = await manager
        .getRepository(OrderEntity)
        .findOneBy({ tenantId: order.tenantId, id: order.id });
      if (!refreshed) throw this.orderNotFound();
      const snapshots = await this.loadItemSnapshots(
        manager,
        refreshed.tenantId,
        refreshed.id,
      );
      const qris =
        refreshed.paymentMethod === OrderPaymentMethod.QRIS &&
        refreshed.status === OrderStatus.PENDING_PAYMENT
          ? await this.restaurantService.getQrisInstruction(
              await this.restaurantService.getConfigEntity(refreshed.tenantId),
              QRIS_URL_TTL_SECONDS,
            )
          : null;
      const proofAttempts = await this.publicProofAttempts(
        manager,
        refreshed.tenantId,
        refreshed.id,
      );
      return this.toOrderData(refreshed, snapshots, qris, proofAttempts);
    });
  }

  async listForCashier(
    actor: AuthenticatedUser,
    input: OrderListInput,
    requestId: string | null,
  ) {
    await this.expireDueOrdersOutsideTransaction(actor.tenantId, requestId);
    const repository = this.dataSource.getRepository(OrderEntity);
    const query = repository
      .createQueryBuilder('order')
      .where('order.tenant_id = :tenantId', { tenantId: actor.tenantId });
    this.applyOrderFilters(
      query,
      input.queue
        ? input
        : {
            ...input,
            status: input.status ?? OrderStatus.PENDING_PAYMENT,
          },
    );
    const [orders, total] = await query
      .orderBy('order.created_at', 'ASC')
      .addOrderBy('order.id', 'ASC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    const itemCounts = await this.itemCounts(
      actor.tenantId,
      orders.map((order) => order.id),
    );
    return new PaginatedResult(
      orders.map((order) => ({
        id: order.id,
        invoiceNumber: order.invoiceNumber,
        tableCode: order.tableCodeSnapshot,
        tableName: order.tableNameSnapshot,
        customerName: order.customerName,
        customerPhoneMasked: maskPhone(order.customerPhone),
        itemCount: itemCounts.get(order.id) ?? 0,
        grandTotal: order.grandTotal,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        expiresAt: order.expiresAt.toISOString(),
        createdAt: order.createdAt.toISOString(),
      })),
      { page: input.page, limit: input.limit, total },
    );
  }

  async getForCashier(
    actor: AuthenticatedUser,
    id: string,
    requestId: string | null,
  ) {
    await this.expireDueOrdersOutsideTransaction(actor.tenantId, requestId, id);
    const order = await this.dataSource
      .getRepository(OrderEntity)
      .findOneBy({ tenantId: actor.tenantId, id });
    if (!order) throw this.orderNotFound();
    const snapshots = await this.loadItemSnapshots(
      this.dataSource.manager,
      actor.tenantId,
      id,
    );
    const history = await this.dataSource
      .getRepository(OrderStatusHistoryEntity)
      .find({
        where: { tenantId: actor.tenantId, orderId: id },
        order: { createdAt: 'ASC', id: 'ASC' },
      });
    const payment = await this.dataSource
      .getRepository(PaymentEntity)
      .findOneBy({ tenantId: actor.tenantId, orderId: id });
    const paymentHistory = payment
      ? await this.dataSource.getRepository(PaymentStatusHistoryEntity).find({
          where: { tenantId: actor.tenantId, paymentId: payment.id },
          order: { createdAt: 'ASC', id: 'ASC' },
        })
      : [];
    const shortages = await this.dataSource
      .getRepository(InventoryShortageEntity)
      .find({
        where: { tenantId: actor.tenantId, orderId: id },
        order: { createdAt: 'ASC', id: 'ASC' },
      });
    const orderData = this.toOrderData(
      order,
      snapshots,
      null,
      await this.publicProofAttempts(
        this.dataSource.manager,
        actor.tenantId,
        order.id,
      ),
    );
    const { trackingToken: _trackingToken, ...staffOrderData } = orderData;
    return {
      ...staffOrderData,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      paymentHistory: paymentHistory.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        actorKind: entry.actorKind,
        actorUserId: entry.actorUserId,
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
      shortages: shortages.map((shortage) => ({
        id: shortage.id,
        orderItemId: shortage.orderItemId,
        ingredientId: shortage.ingredientId,
        ingredientName: shortage.ingredientNameSnapshot,
        requiredQuantity: shortage.requiredQuantity,
        allocatedQuantity: shortage.allocatedQuantity,
        missingQuantity: shortage.missingQuantity,
        resolvedAt: shortage.resolvedAt?.toISOString() ?? null,
      })),
      history: history.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        actorKind: entry.actorKind,
        actorUserId: entry.actorUserId,
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  }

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

  private async buildItemSnapshots(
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
          message: 'Menu item is unavailable',
        });
      }
      if (new Set(item.optionChoiceIds).size !== item.optionChoiceIds.length) {
        throw new ConflictException({
          code: 'OPTION_SELECTION_INVALID',
          message: 'Duplicate option choices are not allowed',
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
            message: 'Option choice is invalid for this menu item',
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
            message: 'Option selection count is invalid',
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
      result.push({
        id: randomUUID(),
        menuItemId: menu.id,
        menuName: menu.name,
        unitPrice: menu.price,
        optionPriceDelta: this.toSafeNumber(optionDelta),
        quantity: item.quantity,
        lineTotal: this.toSafeNumber(lineTotal),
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
        inventoryRequirements: [],
        inventoryRevision: null,
        inventoryTracked: false,
      });
      const inventory = await this.inventoryService.resolveMenuRequirements(
        manager,
        tenantId,
        menu.id,
        item.optionChoiceIds,
        item.quantity,
      );
      result[result.length - 1].inventoryRequirements = inventory.requirements;
      result[result.length - 1].inventoryRevision = inventory.revision;
      result[result.length - 1].inventoryTracked = inventory.tracked;
    }
    await this.inventoryService.assertCartStock(
      manager,
      tenantId,
      result.flatMap((snapshot) => snapshot.inventoryRequirements),
    );
    return result;
  }

  private async loadItemSnapshots(
    manager: EntityManager,
    tenantId: string,
    orderId: string,
  ): Promise<ItemSnapshot[]> {
    const items = await manager.getRepository(OrderItemEntity).find({
      where: { tenantId, orderId },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    const options = items.length
      ? await manager.getRepository(OrderItemOptionEntity).find({
          where: { tenantId, orderItemId: In(items.map((item) => item.id)) },
          order: { sortOrder: 'ASC', id: 'ASC' },
        })
      : [];
    const optionsByItem = new Map<string, OrderItemOptionEntity[]>();
    for (const option of options)
      optionsByItem.set(option.orderItemId, [
        ...(optionsByItem.get(option.orderItemId) ?? []),
        option,
      ]);
    return items.map((item) => ({
      id: item.id,
      menuItemId: item.menuItemId,
      menuName: item.menuNameSnapshot,
      unitPrice: item.unitPrice,
      optionPriceDelta: item.optionPriceDelta,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
      note: item.note,
      options: (optionsByItem.get(item.id) ?? []).map((option) => ({
        id: option.id,
        groupName: option.groupNameSnapshot,
        choiceName: option.choiceNameSnapshot,
        priceDelta: option.priceDelta,
        optionGroupId: option.optionGroupId,
        optionChoiceId: option.optionChoiceId,
      })),
      inventoryRequirements: [],
      inventoryRevision: null,
      inventoryTracked: item.inventoryTracked,
    }));
  }

  private toOrderData(
    order: OrderEntity,
    items: ItemSnapshot[],
    qris: OrderData['qris'],
    proofAttempts: OrderData['proofAttempts'] = [],
  ): OrderData {
    return {
      id: order.id,
      trackingToken: order.publicToken,
      invoiceNumber: order.invoiceNumber,
      tableId: order.tableId,
      tableCode: order.tableCodeSnapshot,
      tableName: order.tableNameSnapshot,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      subtotal: order.subtotal,
      taxRateBps: order.taxRateBps,
      taxAmount: order.taxAmount,
      grandTotal: order.grandTotal,
      actualHpp: order.actualHpp,
      hppComplete: order.hppComplete,
      expiresAt: order.expiresAt.toISOString(),
      createdAt: order.createdAt.toISOString(),
      items,
      qris,
      proofAttempts,
      canResubmitPaymentProof:
        order.paymentMethod === OrderPaymentMethod.QRIS &&
        order.status === OrderStatus.PENDING_PAYMENT &&
        [
          OrderPaymentStatus.PENDING_PROOF,
          OrderPaymentStatus.REJECTED,
        ].includes(order.paymentStatus) &&
        proofAttempts.length < 3,
    };
  }

  private async publicProofAttempts(
    manager: EntityManager,
    tenantId: string,
    orderId: string,
  ) {
    const payment = await manager
      .getRepository(PaymentEntity)
      .findOne({ where: { tenantId, orderId } });
    if (!payment) return [];
    const attempts = await manager
      .getRepository(PaymentProofAttemptEntity)
      .find({
        where: { tenantId, paymentId: payment.id },
        order: { attemptNumber: 'ASC' },
      });
    return attempts.map((attempt) => ({
      id: attempt.id,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      rejectionCode: attempt.rejectionCode,
      rejectionNote: attempt.rejectionNote,
      submittedAt: attempt.submittedAt.toISOString(),
    }));
  }

  private async nextInvoiceNumber(
    manager: EntityManager,
    tenantId: string,
    invoiceDate: string,
  ): Promise<string> {
    await manager.query(
      `INSERT INTO invoice_counters (tenant_id, invoice_date, last_value) VALUES ($1, $2, 0) ON CONFLICT (tenant_id, invoice_date) DO NOTHING`,
      [tenantId, invoiceDate],
    );
    const counter = await manager.getRepository(InvoiceCounterEntity).findOne({
      where: { tenantId, invoiceDate },
      lock: { mode: 'pessimistic_write' },
    });
    if (!counter) throw this.restaurantNotReady();
    if (counter.lastValue >= 9999) {
      throw new ConflictException({
        code: 'INVOICE_COUNTER_EXHAUSTED',
        message: 'Daily invoice counter is exhausted',
      });
    }
    counter.lastValue += 1;
    await manager.getRepository(InvoiceCounterEntity).save(counter);
    return `${invoiceDate.replaceAll('-', '')}-${counter.lastValue.toString().padStart(4, '0')}`;
  }

  private applyOrderFilters(
    query: SelectQueryBuilder<OrderEntity>,
    input: OrderListInput,
  ) {
    if (input.queue) {
      if (input.status || input.paymentStatus) {
        throw new BadRequestException({
          code: 'ORDER_QUEUE_FILTER_CONFLICT',
          message: 'queue cannot be combined with status or paymentStatus',
        });
      }
      if (input.queue === 'payment') {
        query.andWhere('order.status = :paymentQueueStatus', {
          paymentQueueStatus: OrderStatus.PENDING_PAYMENT,
        });
      } else if (input.queue === 'fulfillment') {
        query.andWhere('order.status IN (:...fulfillmentStatuses)', {
          fulfillmentStatuses: [
            OrderStatus.PAID,
            OrderStatus.PROCESSING,
            OrderStatus.READY,
          ],
        });
      } else {
        query.andWhere('order.status <> :expiredStatus', {
          expiredStatus: OrderStatus.EXPIRED,
        });
      }
    }
    if (input.status)
      query.andWhere('order.status = :status', { status: input.status });
    if (input.paymentStatus)
      query.andWhere('order.payment_status = :paymentStatus', {
        paymentStatus: input.paymentStatus,
      });
    if (input.paymentMethod)
      query.andWhere('order.payment_method = :paymentMethod', {
        paymentMethod: input.paymentMethod,
      });
    if (input.tableId)
      query.andWhere('order.table_id = :tableId', { tableId: input.tableId });
  }

  private async itemCounts(
    tenantId: string,
    ids: string[],
  ): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.dataSource
      .getRepository(OrderItemEntity)
      .createQueryBuilder('item')
      .select('item.order_id', 'orderId')
      .addSelect('COUNT(*)', 'count')
      .where('item.order_id IN (:...ids)', { ids })
      .andWhere('item.tenant_id = :tenantId', { tenantId })
      .groupBy('item.order_id')
      .getRawMany<{ orderId: string; count: string }>();
    return new Map(rows.map((row) => [row.orderId, Number(row.count)]));
  }

  private validateIdempotencyKey(key: string | undefined): string {
    if (
      !key ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        key,
      )
    ) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Idempotency-Key must be a UUID v4',
      });
    }
    return key;
  }

  private hashRequest(input: CreateOrderInput): string {
    const normalized = {
      customerName: input.customerName ?? null,
      customerPhone: input.customerPhone,
      paymentMethod: input.paymentMethod,
      items: input.items.map((item) => ({
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        note: item.note ?? null,
        optionChoiceIds: item.optionChoiceIds,
      })),
    };
    return createHash('sha256')
      .update(JSON.stringify(normalized))
      .digest('hex');
  }

  private toSafeNumber(value: bigint): number {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw this.restaurantNotReady();
    return number;
  }

  private tableNotFound() {
    return new NotFoundException({
      code: 'TABLE_NOT_FOUND',
      message: 'Table not found',
    });
  }
  private orderNotFound() {
    return new NotFoundException({
      code: 'ORDER_NOT_FOUND',
      message: 'Order not found',
    });
  }
  private pendingLimit() {
    return new ConflictException({
      code: 'TABLE_PENDING_ORDER_LIMIT',
      message: 'This table has too many pending orders',
    });
  }
  private qrisUnavailable() {
    return new ServiceUnavailableException({
      code: 'QRIS_UNAVAILABLE',
      message: 'QRIS payment is unavailable',
    });
  }
  private restaurantNotReady() {
    return new ServiceUnavailableException({
      code: 'RESTAURANT_NOT_READY',
      message: 'Restaurant configuration is not ready',
    });
  }
}

function formatLocalDate(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function maskPhone(phone: string): string {
  if (phone.length <= 6) return '••••';
  return `${phone.slice(0, 4)}••••${phone.slice(-3)}`;
}
