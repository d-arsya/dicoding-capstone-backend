import type { InventoryRequirement } from '../inventory/inventory.service.js';
import {
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
  type OrderEntity,
  type OrderSource,
} from './entities/order.entity.js';
import { restaurantNotReady } from './order-errors.js';
import {
  PaymentProvider,
  type PaymentEntity,
} from './entities/payment.entity.js';

export interface ItemSnapshot {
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

export interface OrderData {
  id: string;
  trackingToken: string;
  invoiceNumber: string;
  tableId: string;
  tableCode: string;
  tableName: string;
  source: OrderSource;
  sourceOrderId: string | null;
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
    mode: string;
    qrisUrl: string;
    expiresAt: string;
    payload: string;
    mdrFee?: number | null;
  } | null;
  payment: {
    provider: PaymentProvider;
    qrisMode: 'manual_proof' | 'midtrans' | null;
    mdrHandling: 'absorb' | 'pass_to_customer' | null;
    mdrRateBps: number;
    baseAmount: number;
    customerFeeAmount: number;
    chargedAmount: number;
    providerMdrAmount: number;
  };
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

export function toOrderData(
  order: OrderEntity,
  items: ItemSnapshot[],
  qris: OrderData['qris'],
  payment: PaymentEntity | null,
  proofAttempts: OrderData['proofAttempts'] = [],
): OrderData {
  return {
    id: order.id,
    trackingToken: order.publicToken,
    invoiceNumber: order.invoiceNumber,
    tableId: order.tableId,
    tableCode: order.tableCodeSnapshot,
    tableName: order.tableNameSnapshot,
    source: order.source,
    sourceOrderId: order.sourceOrderId,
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
    payment: paymentSummary(order, payment),
    proofAttempts,
    canResubmitPaymentProof:
      order.paymentMethod === OrderPaymentMethod.QRIS &&
      order.status === OrderStatus.PENDING_PAYMENT &&
      [OrderPaymentStatus.PENDING_PROOF, OrderPaymentStatus.REJECTED].includes(
        order.paymentStatus,
      ) &&
      proofAttempts.length < 3,
  };
}

function paymentSummary(
  order: OrderEntity,
  payment: PaymentEntity | null,
): OrderData['payment'] {
  const provider = payment?.paymentProvider ?? PaymentProvider.MANUAL;
  return {
    provider,
    qrisMode:
      order.paymentMethod === OrderPaymentMethod.QRIS
        ? provider === PaymentProvider.MIDTRANS
          ? 'midtrans'
          : 'manual_proof'
        : null,
    mdrHandling:
      provider === PaymentProvider.MIDTRANS
        ? (payment?.mdrHandling ?? 'absorb')
        : null,
    mdrRateBps: payment?.mdrRateBps ?? 0,
    baseAmount: payment?.amount ?? order.grandTotal,
    customerFeeAmount: payment?.customerFeeAmount ?? 0,
    chargedAmount: payment?.chargedAmount ?? order.grandTotal,
    providerMdrAmount: payment?.providerMdrAmount ?? 0,
  };
}

export function toSafeNumber(value: bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw restaurantNotReady();
  return number;
}

export function formatLocalDate(date: Date, timezone: string): string {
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

export function maskPhone(phone: string): string {
  if (phone.length <= 6) return '••••';
  return `${phone.slice(0, 4)}••••${phone.slice(-3)}`;
}
