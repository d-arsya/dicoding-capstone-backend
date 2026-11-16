import { ApiProperty } from '@nestjs/swagger';
import { OrderItemResponseDto } from './order-response.dto.js';

export class ShiftActorResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() displayName!: string;
}

export class CashierShiftResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['open', 'closed'] }) status!: string;
  @ApiProperty({ type: ShiftActorResponseDto })
  openedBy!: ShiftActorResponseDto;
  @ApiProperty({ type: ShiftActorResponseDto, nullable: true })
  closedBy!: ShiftActorResponseDto | null;
  @ApiProperty({ format: 'date-time' }) openedAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  closedAt!: string | null;
  @ApiProperty() openingCash!: number;
  @ApiProperty() cashSales!: number;
  @ApiProperty() qrisSales!: number;
  @ApiProperty() totalSales!: number;
  @ApiProperty() transactionCount!: number;
  @ApiProperty() expectedCash!: number;
  @ApiProperty({ type: Number, nullable: true }) countedCash!: number | null;
  @ApiProperty({ type: Number, nullable: true }) variance!: number | null;
}

export class CurrentCashierShiftResponseDto {
  @ApiProperty({ type: CashierShiftResponseDto, nullable: true })
  shift!: CashierShiftResponseDto | null;
}

export class VoidOrderResponseDto {
  @ApiProperty({ format: 'uuid' }) orderId!: string;
  @ApiProperty({ enum: ['voided'] }) status!: string;
  @ApiProperty({ enum: ['voided'] }) paymentStatus!: string;
  @ApiProperty() reason!: string;
}

export class ReceiptResponseDto {
  @ApiProperty() restaurantName!: string;
  @ApiProperty() city!: string;
  @ApiProperty() invoiceNumber!: string;
  @ApiProperty() tableCode!: string;
  @ApiProperty() tableName!: string;
  @ApiProperty({ type: [OrderItemResponseDto] }) items!: OrderItemResponseDto[];
  @ApiProperty() subtotal!: number;
  @ApiProperty() taxRateBps!: number;
  @ApiProperty() taxAmount!: number;
  @ApiProperty() grandTotal!: number;
  @ApiProperty({ enum: ['cash', 'qris'] }) paymentMethod!: string;
  @ApiProperty({ format: 'date-time' }) paidAt!: string;
  @ApiProperty({ type: String, nullable: true }) cashierName!: string | null;
}
