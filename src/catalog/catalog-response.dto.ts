import { ApiProperty } from '@nestjs/swagger';
import { ApiMetaDto } from '../common/api-response.dto.js';
import { QrisInstructionResponseDto } from '../restaurant/qris-response.dto.js';

export class MenuOptionChoiceResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ example: 5000 }) priceDelta!: number;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() isActive!: boolean;
}

export class MenuOptionGroupResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() minSelections!: number;
  @ApiProperty() maxSelections!: number;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ type: [MenuOptionChoiceResponseDto] })
  choices!: MenuOptionChoiceResponseDto[];
}

export class CategoryResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ required: false }) itemCount?: number;
}

export class MenuImageResponseDto {
  @ApiProperty() url!: string;
  @ApiProperty() expiresAt!: string;
}

export class MenuItemResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) categoryId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ example: 48000 }) price!: number;
  @ApiProperty({ type: MenuImageResponseDto, nullable: true })
  image!: MenuImageResponseDto | null;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() isActive!: boolean;
  @ApiProperty() isAvailable!: boolean;
  @ApiProperty() inventoryTracked!: boolean;
  @ApiProperty({ type: Boolean, nullable: true })
  inventoryAvailable!: boolean | null;
  @ApiProperty() effectiveAvailable!: boolean;
  @ApiProperty({ type: [MenuOptionGroupResponseDto] })
  optionGroups!: MenuOptionGroupResponseDto[];
}

export class CategoryListResponseDto {
  @ApiProperty({ type: [CategoryResponseDto] }) data!: CategoryResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class MenuItemListResponseDto {
  @ApiProperty({ type: [MenuItemResponseDto] }) data!: MenuItemResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class PublicCatalogCategoryResponseDto extends CategoryResponseDto {
  @ApiProperty({ type: [MenuItemResponseDto] })
  items!: MenuItemResponseDto[];
}

export class PublicPaymentMethodResponseDto {
  @ApiProperty({ enum: ['cash', 'qris'] }) method!: 'cash' | 'qris';
  @ApiProperty() enabled!: boolean;
  @ApiProperty({
    enum: ['manual_proof', 'midtrans'],
    nullable: true,
  })
  qrisMode!: 'manual_proof' | 'midtrans' | null;
  @ApiProperty({
    enum: ['absorb', 'pass_to_customer'],
    nullable: true,
  })
  mdrHandling!: 'absorb' | 'pass_to_customer' | null;
  @ApiProperty({ example: 70 }) mdrRateBps!: number;
}

export class PublicCatalogResponseDto {
  @ApiProperty() generatedAt!: string;
  @ApiProperty({ format: 'uuid' }) restaurantId!: string;
  @ApiProperty() restaurantName!: string;
  @ApiProperty() city!: string;
  @ApiProperty() timezone!: string;
  @ApiProperty({ format: 'uri' }) qrBaseUrl!: string;
  @ApiProperty() priceIncludesTax!: false;
  @ApiProperty({ type: [PublicPaymentMethodResponseDto] })
  paymentMethods!: PublicPaymentMethodResponseDto[];
  @ApiProperty({ type: QrisInstructionResponseDto, nullable: true })
  qris!: QrisInstructionResponseDto | null;
  @ApiProperty({ type: [PublicCatalogCategoryResponseDto] })
  categories!: Array<CategoryResponseDto & { items: MenuItemResponseDto[] }>;
  @ApiProperty({ type: Object }) taxRate!: {
    rateBps: number;
    effectiveFrom: string;
  };
}
