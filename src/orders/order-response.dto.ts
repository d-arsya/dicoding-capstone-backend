import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { ApiMetaDto } from '../common/api-response.dto.js';
import { QrisInstructionResponseDto } from '../restaurant/qris-response.dto.js';
import { PaymentProofResponseDto } from './payment-response.dto.js';

export class OrderOptionResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() groupName!: string;
  @ApiProperty() choiceName!: string;
  @ApiProperty({ example: 5000 }) priceDelta!: number;
}

export class OrderItemResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) menuItemId!: string;
  @ApiProperty() menuName!: string;
  @ApiProperty({ example: 48000 }) unitPrice!: number;
  @ApiProperty({ example: 5000 }) optionPriceDelta!: number;
  @ApiProperty() quantity!: number;
  @ApiProperty({ example: 106000 }) lineTotal!: number;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: [OrderOptionResponseDto] })
  options!: OrderOptionResponseDto[];
}

export class OrderPaymentSummaryResponseDto {
  @ApiProperty({ enum: ['manual', 'midtrans'] }) provider!: string;
  @ApiProperty({
    enum: ['manual_proof', 'midtrans'],
    nullable: true,
  })
  qrisMode!: string | null;
  @ApiProperty({
    enum: ['absorb', 'pass_to_customer'],
    nullable: true,
  })
  mdrHandling!: string | null;
  @ApiProperty({ example: 70 }) mdrRateBps!: number;
  @ApiProperty({ example: 100000 }) baseAmount!: number;
  @ApiProperty({ example: 705 }) customerFeeAmount!: number;
  @ApiProperty({ example: 100705 }) chargedAmount!: number;
  @ApiProperty({ example: 705 }) providerMdrAmount!: number;
}

export class OrderResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() trackingToken!: string;
  @ApiProperty({ example: '20261111-0001' }) invoiceNumber!: string;
  @ApiProperty({ format: 'uuid' }) tableId!: string;
  @ApiProperty() tableCode!: string;
  @ApiProperty() tableName!: string;
  @ApiProperty({
    enum: [
      'pending_payment',
      'paid',
      'processing',
      'ready',
      'delivered',
      'expired',
      'voided',
    ],
  })
  status!: string;
  @ApiProperty({ enum: ['cash', 'qris'] }) paymentMethod!: string;
  @ApiProperty({
    enum: [
      'pending_payment',
      'pending_proof',
      'pending_verification',
      'rejected',
      'paid',
      'expired',
      'voided',
    ],
  })
  paymentStatus!: string;
  @ApiProperty({ enum: ['customer', 'cashier'] }) source!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  sourceOrderId!: string | null;
  @ApiProperty({ example: 212000 }) subtotal!: number;
  @ApiProperty({ example: 1100 }) taxRateBps!: number;
  @ApiProperty({ example: 23320 }) taxAmount!: number;
  @ApiProperty({ example: 235320 }) grandTotal!: number;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: [OrderItemResponseDto] }) items!: OrderItemResponseDto[];
  @ApiProperty({ type: QrisInstructionResponseDto, nullable: true })
  qris!: QrisInstructionResponseDto | null;
  @ApiProperty({ type: OrderPaymentSummaryResponseDto })
  payment!: OrderPaymentSummaryResponseDto;
  @ApiProperty({ type: [PaymentProofResponseDto] })
  proofAttempts!: PaymentProofResponseDto[];
  @ApiProperty()
  canResubmitPaymentProof!: boolean;
  @ApiProperty({ type: Number, nullable: true, example: 12000 })
  actualHpp!: number | null;
  @ApiProperty({ type: Boolean, nullable: true })
  hppComplete!: boolean | null;
}

export class OrderQueueResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) tableId!: string;
  @ApiProperty() invoiceNumber!: string;
  @ApiProperty() tableCode!: string;
  @ApiProperty() tableName!: string;
  @ApiProperty({ type: String, nullable: true }) customerName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  customerPhoneMasked!: string | null;
  @ApiProperty() itemCount!: number;
  @ApiProperty({ example: 235320 }) grandTotal!: number;
  @ApiProperty({
    enum: [
      'pending_payment',
      'paid',
      'processing',
      'ready',
      'delivered',
      'expired',
      'voided',
    ],
  })
  status!: string;
  @ApiProperty({ enum: ['cash', 'qris'] }) paymentMethod!: string;
  @ApiProperty({
    enum: [
      'pending_payment',
      'pending_proof',
      'pending_verification',
      'rejected',
      'paid',
      'expired',
      'voided',
    ],
  })
  paymentStatus!: string;
  @ApiProperty({ enum: ['customer', 'cashier'] }) source!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  sourceOrderId!: string | null;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class OrderQueueListResponseDto {
  @ApiProperty({ type: [OrderQueueResponseDto] })
  data!: OrderQueueResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class OrderHistoryResponseDto {
  @ApiProperty({
    enum: [
      'pending_payment',
      'paid',
      'processing',
      'ready',
      'delivered',
      'expired',
      'voided',
    ],
    nullable: true,
  })
  fromStatus!: string | null;
  @ApiProperty({
    enum: [
      'pending_payment',
      'paid',
      'processing',
      'ready',
      'delivered',
      'expired',
      'voided',
    ],
  })
  toStatus!: string;
  @ApiProperty({ enum: ['customer', 'system', 'staff'] })
  actorKind!: string;
  @ApiProperty({ format: 'uuid', nullable: true })
  actorUserId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class StaffOrderDetailResponseDto extends OrderResponseDto {
  @ApiHideProperty()
  declare trackingToken: never;
  @ApiProperty({ type: String, nullable: true })
  customerName!: string | null;
  @ApiProperty()
  customerPhone!: string;
  @ApiProperty({ type: [OrderHistoryResponseDto] })
  history!: OrderHistoryResponseDto[];
  @ApiProperty({ type: [OrderHistoryResponseDto] })
  paymentHistory!: OrderHistoryResponseDto[];
  @ApiProperty({ type: () => [InventoryShortageResponseDto] })
  shortages!: InventoryShortageResponseDto[];
}

export class InventoryShortageResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) orderItemId!: string;
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty() ingredientName!: string;
  @ApiProperty() requiredQuantity!: number;
  @ApiProperty() allocatedQuantity!: number;
  @ApiProperty() missingQuantity!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resolvedAt!: string | null;
}
