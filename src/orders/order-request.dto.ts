import { ApiProperty } from '@nestjs/swagger';

export class CreateOrderItemRequestDto {
  @ApiProperty({ format: 'uuid' })
  menuItemId!: string;
  @ApiProperty({ minimum: 1, maximum: 20, example: 2 })
  quantity!: number;
  @ApiProperty({ required: false, maxLength: 200 })
  note?: string;
  @ApiProperty({ type: [String], format: 'uuid', required: false })
  optionChoiceIds?: string[];
}

export class CreateOrderRequestDto {
  @ApiProperty({ required: false, maxLength: 120 })
  customerName?: string;
  @ApiProperty({ example: '081234567890' })
  customerPhone!: string;
  @ApiProperty({ enum: ['cash', 'qris'] })
  paymentMethod!: string;
  @ApiProperty({ type: [CreateOrderItemRequestDto] })
  items!: CreateOrderItemRequestDto[];
}

export class AdditionalOrderRequestDto {
  @ApiProperty({ enum: ['cash', 'qris'] })
  paymentMethod!: string;
  @ApiProperty({ type: [CreateOrderItemRequestDto] })
  items!: CreateOrderItemRequestDto[];
}
