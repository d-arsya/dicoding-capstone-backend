import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import { ChatSessionService } from '../chatbot/chat-session.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  MidtransCredentialMode,
  QrisMdrHandling,
  QrisMode,
  RestaurantConfigEntity,
} from '../restaurant/entities/restaurant-config.entity.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { TaxRateEntity } from '../restaurant/entities/tax-rate.entity.js';
import { RestaurantTableEntity } from '../tables/entities/restaurant-table.entity.js';
import { OutboxService } from '../integrations/outbox.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { MidtransClient } from '../integrations/midtrans/midtrans.client.js';
import { IdempotencyRecordEntity } from './entities/idempotency-record.entity.js';
import { InvoiceCounterEntity } from './entities/invoice-counter.entity.js';
import { PaymentEntity, PaymentProvider } from './entities/payment.entity.js';
import { PaymentStatusHistoryEntity } from './entities/payment-status-history.entity.js';
import {
  OrderEntity,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderSource,
  OrderStatus,
} from './entities/order.entity.js';
import { OrderItemOptionEntity } from './entities/order-item-option.entity.js';
import { OrderItemEntity } from './entities/order-item.entity.js';
import {
  OrderHistoryActor,
  OrderStatusHistoryEntity,
} from './entities/order-status-history.entity.js';
import type { CreateOrderInput } from './order.schemas.js';
import { roundHalfUp } from './order-calculation.js';
import {
  calculateQrisPaymentAmounts,
  parseProviderRupiah,
  QRIS_MDR_RATE_BPS,
} from './qris-mdr.js';
import { CashierShiftService } from './cashier-shift.service.js';
import {
  orderNotFound,
  pendingLimit,
  qrisUnavailable,
  restaurantNotReady,
  tableNotFound,
} from './order-errors.js';
import {
  IDEMPOTENCY_RETENTION_MS,
  loadItemSnapshots,
  publicProofAttempts,
  validateIdempotencyKey,
} from './order-helpers.js';
import {
  formatLocalDate,
  toOrderData,
  toSafeNumber,
  type OrderData,
} from './order-mappers.js';
import { OrdersService } from './orders.service.js';

const ORDER_CREATE_OPERATION = 'public.order.create';
const QRIS_URL_TTL_SECONDS = 900;

interface StaffOrderContext {
  actor: AuthenticatedUser;
  sourceOrderId: string;
}

@Injectable()
export class PublicOrderService {
  private readonly logger = new Logger(PublicOrderService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
    private readonly authService: AuthService,
    private readonly inventoryService: InventoryService,
    private readonly outbox: OutboxService,
    private readonly shifts: CashierShiftService,
    private readonly ordersService: OrdersService,
    private readonly chatSessions: ChatSessionService,
    private readonly midtrans: MidtransClient,
  ) {}

  async createPublicOrder(
    tableToken: string,
    input: CreateOrderInput,
    idempotencyKey: string | undefined,
    requestId: string | null,
    staffContext?: StaffOrderContext,
  ): Promise<{ data: OrderData; replay: boolean }> {
    const key = validateIdempotencyKey(idempotencyKey);
    const requestHash = this.hashRequest(input);
    return this.dataSource.transaction(async (manager) => {
      const table = await manager.getRepository(RestaurantTableEntity).findOne({
        where: { qrToken: tableToken, isActive: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!table) throw tableNotFound();

      let sourceOrder: OrderEntity | null = null;
      if (staffContext) {
        await this.shifts.requireOpen(manager, table.tenantId);
        sourceOrder = await manager.getRepository(OrderEntity).findOne({
          where: {
            tenantId: staffContext.actor.tenantId,
            id: staffContext.sourceOrderId,
            tableId: table.id,
          },
          lock: { mode: 'pessimistic_read' },
        });
        if (
          !sourceOrder ||
          ![
            OrderStatus.PENDING_PAYMENT,
            OrderStatus.PAID,
            OrderStatus.PROCESSING,
            OrderStatus.READY,
          ].includes(sourceOrder.status)
        )
          throw new ConflictException({
            code: 'ADDITIONAL_ORDER_SOURCE_INACTIVE',
            message:
              'Pesanan tambahan memerlukan pesanan asal yang masih aktif',
          });
      }

      const scopeType = staffContext ? 'order' : 'table';
      const scopeId = staffContext?.sourceOrderId ?? table.id;
      const operation = staffContext
        ? 'staff.order.additional'
        : ORDER_CREATE_OPERATION;

      const existing = await manager
        .getRepository(IdempotencyRecordEntity)
        .findOne({
          where: {
            tenantId: table.tenantId,
            scopeType,
            scopeId,
            operation,
            idempotencyKey: key,
          },
        });
      if (existing && existing.expiresAt.getTime() > Date.now()) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'Idempotency key sudah dipakai untuk permintaan lain',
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
      await this.ordersService.expireDueOrders(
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
      if (pendingCount >= 3) throw pendingLimit();

      const config = await manager
        .getRepository(RestaurantConfigEntity)
        .findOne({
          where: { id: table.tenantId },
          lock: { mode: 'pessimistic_read' },
        });
      if (!config) throw restaurantNotReady();
      const taxRate = await manager
        .getRepository(TaxRateEntity)
        .createQueryBuilder('rate')
        .where('rate.tenant_id = :tenantId', { tenantId: table.tenantId })
        .andWhere('rate.effective_from <= :now', { now })
        .andWhere('rate.cancelled_at IS NULL')
        .orderBy('rate.effective_from', 'DESC')
        .addOrderBy('rate.id', 'DESC')
        .getOne();
      if (!taxRate) throw restaurantNotReady();

      const snapshots = await this.ordersService.buildItemSnapshots(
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
      const subtotalNumber = toSafeNumber(subtotal);
      const taxNumber = toSafeNumber(taxAmount);
      const grandTotalNumber = toSafeNumber(grandTotal);
      const invoiceDate = formatLocalDate(now, config.timezone);
      const invoiceNumber = await this.nextInvoiceNumber(
        manager,
        table.tenantId,
        invoiceDate,
      );
      const publicToken = randomBytes(32).toString('base64url');
      const paymentMethod = input.paymentMethod as OrderPaymentMethod;
      const isMidtrans =
        paymentMethod === OrderPaymentMethod.QRIS &&
        config.qrisMode === QrisMode.MIDTRANS &&
        !staffContext;

      const paymentAmounts = isMidtrans
        ? calculateQrisPaymentAmounts(grandTotalNumber, config.qrisMdrHandling)
        : {
            baseAmount: grandTotalNumber,
            chargedAmount: grandTotalNumber,
            customerFeeAmount: 0,
            providerMdrAmount: 0,
          };

      const paymentStatus =
        paymentMethod === OrderPaymentMethod.QRIS &&
        !staffContext &&
        !isMidtrans
          ? OrderPaymentStatus.PENDING_PROOF
          : OrderPaymentStatus.PENDING_PAYMENT;

      const orderId = randomUUID();
      let qris = null;
      let midtransTxId: string | null = null;
      let midtransQrUrl: string | null = null;
      let midtransQrPayload: string | null = null;

      if (paymentMethod === OrderPaymentMethod.QRIS) {
        if (isMidtrans) {
          const credentials = this.midtrans.resolveCredentials(
            config.midtransCredentialMode === MidtransCredentialMode.CUSTOM
              ? {
                  serverKey: config.midtransServerKey || undefined,
                  clientKey: config.midtransClientKey || undefined,
                  isProduction: config.midtransIsProduction,
                }
              : null,
          );
          const midtransItems = snapshots.map((s) => ({
            id: s.id.slice(0, 50),
            price: s.unitPrice + s.optionPriceDelta,
            quantity: s.quantity,
            name: s.menuName.slice(0, 50),
          }));
          if (taxNumber > 0) {
            midtransItems.push({
              id: 'TAX',
              price: taxNumber,
              quantity: 1,
              name: 'Pajak Restoran (PB1)',
            });
          }
          if (paymentAmounts.customerFeeAmount > 0) {
            midtransItems.push({
              id: 'MDR-FEE',
              price: paymentAmounts.customerFeeAmount,
              quantity: 1,
              name: 'Biaya Layanan QRIS',
            });
          }

          let chargeRes;
          try {
            chargeRes = await this.midtrans.chargeQris(credentials, {
              orderId,
              grossAmount: paymentAmounts.chargedAmount,
              items: midtransItems,
              customer: {
                firstName: input.customerName || 'Pelanggan',
                phone: input.customerPhone,
              },
            });
          } catch (error) {
            this.logger.error('Failed to charge Midtrans QRIS', error);
            throw qrisUnavailable();
          }

          if (
            chargeRes.orderId !== orderId ||
            chargeRes.paymentType !== 'qris' ||
            parseProviderRupiah(chargeRes.grossAmount) !==
              paymentAmounts.chargedAmount ||
            !chargeRes.transactionId
          ) {
            this.logger.error(
              `Midtrans charge response mismatch for order ${orderId}`,
            );
            throw qrisUnavailable();
          }

          midtransTxId = chargeRes.transactionId;
          const qrAction = chargeRes.actions?.find(
            (a) =>
              a.name === 'generate-qr-code' || a.name === 'generate-qr-code-v2',
          );
          midtransQrUrl = qrAction?.url || null;
          midtransQrPayload = chargeRes.qrString || null;

          const expiryDate = new Date(
            now.getTime() + config.orderExpiryMinutes * 60_000,
          );
          qris = {
            mode: 'midtrans',
            qrisUrl: midtransQrUrl || '',
            payload: midtransQrPayload || '',
            expiresAt: expiryDate.toISOString(),
            mdrFee:
              paymentAmounts.customerFeeAmount > 0
                ? paymentAmounts.customerFeeAmount
                : null,
          };
        } else {
          const manualQris = await this.restaurantService.getQrisInstruction(
            config,
            QRIS_URL_TTL_SECONDS,
          );
          if (!manualQris) throw qrisUnavailable();
          qris = {
            mode: 'manual_proof',
            qrisUrl: manualQris.qrisUrl,
            payload: manualQris.payload,
            expiresAt: manualQris.expiresAt,
            mdrFee: null,
          };
        }
      }

      const chatSessionId = staffContext
        ? null
        : await this.chatSessionId(input.chatSessionToken, table);
      const recommendationIds = await validRecommendationIds(
        manager,
        table.tenantId,
        input.items,
      );
      const order = manager.getRepository(OrderEntity).create({
        id: orderId,
        tenantId: table.tenantId,
        tableId: table.id,
        tableCodeSnapshot: table.code,
        tableNameSnapshot: table.name,
        publicToken,
        customerName: input.customerName ?? null,
        customerPhone: input.customerPhone,
        source: staffContext ? OrderSource.CASHIER : OrderSource.CUSTOMER,
        createdBy: staffContext?.actor.id ?? null,
        sourceOrderId: staffContext?.sourceOrderId ?? null,
        chatSessionId,
        recommendationSession: staffContext
          ? null
          : (input.recommendationSession ?? null),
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
        voidedAt: null,
        voidedBy: null,
        voidAuthorizedBy: null,
        voidReason: null,
        expiresAt: new Date(now.getTime() + config.orderExpiryMinutes * 60_000),
      });
      await manager.getRepository(OrderEntity).save(order);
      const payment = manager.getRepository(PaymentEntity).create({
        id: randomUUID(),
        tenantId: table.tenantId,
        orderId: order.id,
        shiftId: null,
        method: paymentMethod,
        status: paymentStatus,
        amount: grandTotalNumber,
        paymentProvider: isMidtrans
          ? PaymentProvider.MIDTRANS
          : PaymentProvider.MANUAL,
        providerTransactionId: midtransTxId,
        providerQrUrl: midtransQrUrl,
        providerQrPayload: midtransQrPayload,
        providerStatus: isMidtrans ? 'pending' : null,
        mdrRateBps: isMidtrans ? QRIS_MDR_RATE_BPS : 0,
        mdrHandling: isMidtrans
          ? config.qrisMdrHandling
          : QrisMdrHandling.ABSORB,
        chargedAmount: paymentAmounts.chargedAmount,
        customerFeeAmount: paymentAmounts.customerFeeAmount,
        providerMdrAmount: paymentAmounts.providerMdrAmount,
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
        actorKind: staffContext ? 'staff' : 'customer',
        actorUserId: staffContext?.actor.id ?? null,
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
            recommendationRequestId: recommendationIds[index] ?? null,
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
        actorKind: staffContext
          ? OrderHistoryActor.STAFF
          : OrderHistoryActor.CUSTOMER,
        actorUserId: staffContext?.actor.id ?? null,
        reason: null,
        requestId,
      });
      await this.authService.writeAudit(manager, {
        tenantId: table.tenantId,
        actorUserId: staffContext?.actor.id,
        action: staffContext ? 'order.additional_created' : 'order.created',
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
          sourceOrderId: staffContext?.sourceOrderId,
        },
      });
      await this.outbox.enqueueOrderEvent(manager, {
        tenantId: table.tenantId,
        orderId: order.id,
        eventType: 'order.created',
        updatedAt: order.updatedAt,
      });

      const data = toOrderData(order, snapshots, qris, payment);
      await manager.getRepository(IdempotencyRecordEntity).save({
        id: randomUUID(),
        tenantId: table.tenantId,
        scopeType,
        scopeId,
        operation,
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
      if (!order) throw orderNotFound();
      await this.restaurantService.getConfigEntity(order.tenantId);
      await this.ordersService.expireDueOrders(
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
      if (!refreshed) throw orderNotFound();
      const snapshots = await loadItemSnapshots(
        manager,
        refreshed.tenantId,
        refreshed.id,
      );
      const payment = await manager
        .getRepository(PaymentEntity)
        .findOneBy({ tenantId: refreshed.tenantId, orderId: refreshed.id });
      let qris = null;
      if (
        refreshed.paymentMethod === OrderPaymentMethod.QRIS &&
        refreshed.status === OrderStatus.PENDING_PAYMENT
      ) {
        if (payment?.paymentProvider === PaymentProvider.MIDTRANS) {
          qris = {
            mode: 'midtrans',
            qrisUrl: payment.providerQrUrl || '',
            payload: payment.providerQrPayload || '',
            expiresAt: refreshed.expiresAt.toISOString(),
            mdrFee:
              payment.customerFeeAmount > 0 ? payment.customerFeeAmount : null,
          };
        } else {
          const manualQris = await this.restaurantService.getQrisInstruction(
            await this.restaurantService.getConfigEntity(refreshed.tenantId),
            QRIS_URL_TTL_SECONDS,
          );
          if (manualQris) {
            qris = {
              mode: 'manual_proof',
              qrisUrl: manualQris.qrisUrl,
              payload: manualQris.payload,
              expiresAt: manualQris.expiresAt,
              mdrFee: null,
            };
          }
        }
      }
      const proofAttempts = await publicProofAttempts(
        manager,
        refreshed.tenantId,
        refreshed.id,
      );
      return toOrderData(refreshed, snapshots, qris, payment, proofAttempts);
    });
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
    if (!counter) throw restaurantNotReady();
    if (counter.lastValue >= 9999) {
      throw new ConflictException({
        code: 'INVOICE_COUNTER_EXHAUSTED',
        message: 'Nomor invoice hari ini sudah habis',
      });
    }
    counter.lastValue += 1;
    await manager.getRepository(InvoiceCounterEntity).save(counter);
    return `${invoiceDate.replaceAll('-', '')}-${counter.lastValue.toString().padStart(4, '0')}`;
  }

  /** Atribusi chatbot (kontrak-chatbot.md 3.5); tidak pernah menggagalkan pesanan. */
  private async chatSessionId(
    token: string | undefined,
    table: RestaurantTableEntity,
  ): Promise<string | null> {
    if (!token) return null;
    const sessionId = await this.chatSessions
      .attributableSessionId(token, table)
      .catch(() => null);
    if (!sessionId) {
      this.logger.warn(
        { tableId: table.id },
        'Chat session token for order attribution was ignored',
      );
    }
    return sessionId;
  }

  private hashRequest(input: CreateOrderInput): string {
    // chatSessionToken sengaja tidak ikut: token bisa diperpanjang di antara
    // dua percobaan kirim pesanan yang sama.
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
}

/**
 * Id rekomendasi per baris, hanya bila permintaan itu milik tenant ini dan memang
 * menawarkan menu tersebut; selain itu null (atribusi diabaikan, pesanan tetap dibuat).
 * Membaca tabel rekomendasi langsung agar modul pesanan tidak bergantung ke modul itu.
 */
export async function validRecommendationIds(
  manager: EntityManager,
  tenantId: string,
  items: Array<{
    menuItemId: string;
    recommendationRequestId?: string | undefined;
  }>,
): Promise<Array<string | null>> {
  const requested = [
    ...new Set(
      items.flatMap((item) =>
        item.recommendationRequestId ? [item.recommendationRequestId] : [],
      ),
    ),
  ];
  if (!requested.length) return items.map(() => null);
  const rows = (await manager.query(
    `SELECT "id", "items" FROM "recommendation_requests"
     WHERE "tenant_id" = $1 AND "id" = ANY($2::uuid[]) AND "holdout" = false`,
    [tenantId, requested],
  )) as Array<{ id: string; items: Array<{ menuItemId: string }> }>;
  const offered = new Map(
    rows.map((row) => [
      row.id,
      new Set(row.items.map((item) => item.menuItemId)),
    ]),
  );
  return items.map((item) =>
    item.recommendationRequestId &&
    offered.get(item.recommendationRequestId)?.has(item.menuItemId)
      ? item.recommendationRequestId
      : null,
  );
}
