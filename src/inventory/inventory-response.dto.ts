import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ApiMetaDto } from '../common/api-response.dto.js';
import { IngredientBaseUnit } from './entities/ingredient.entity.js';

export class IngredientStockSummaryDto {
  @ApiProperty() validQuantity!: number;
  @ApiProperty() expiredQuantity!: number;
  @ApiProperty() lowStockThreshold!: number;
  @ApiProperty({ enum: ['out_of_stock', 'low_stock', 'in_stock'] })
  stockStatus!: string;
}

export class IngredientResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['gram', 'milliliter', 'piece'] }) baseUnit!: string;
  @ApiProperty() requiresExpiry!: boolean;
  @ApiProperty() lowStockThreshold!: number;
  @ApiProperty() isActive!: boolean;
  @ApiProperty() stock!: IngredientStockSummaryDto;
}

export class IngredientListResponseDto {
  @ApiProperty({ type: [IngredientResponseDto] })
  data!: IngredientResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class PurchaseItemResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty() ingredientName!: string;
  @ApiProperty() baseUnit!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty() totalCost!: number;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  expiresOn!: string | null;
}

export class PurchaseResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['draft', 'received', 'cancelled'] }) status!: string;
  @ApiProperty() purchasedOn!: string;
  @ApiProperty({ type: String, nullable: true }) supplierName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  referenceNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ format: 'uuid' }) createdBy!: string;
  @ApiProperty({ format: 'uuid', nullable: true }) receivedBy!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  receivedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  recordedReceivedAt!: string | null;
  @ApiProperty({ type: [PurchaseItemResponseDto] })
  items!: PurchaseItemResponseDto[];
  @ApiProperty() totalCost!: number;
}

export class PurchaseListResponseDto {
  @ApiProperty({ type: [PurchaseResponseDto] }) data!: PurchaseResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class StockBatchResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty() originalQuantity!: number;
  @ApiProperty() remainingQuantity!: number;
  @ApiProperty() originalCost!: number;
  @ApiProperty() remainingCost!: number;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  expiresOn!: string | null;
  @ApiProperty() receivedAt!: string;
  @ApiProperty({ enum: ['available', 'expired', 'depleted'] }) status!: string;
}

export class StockBatchListResponseDto {
  @ApiProperty({ type: [StockBatchResponseDto] })
  data!: StockBatchResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class StockLedgerResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty({ format: 'uuid' }) batchId!: string;
  @ApiProperty() movementType!: string;
  @ApiProperty() quantityDelta!: number;
  @ApiProperty() costDelta!: number;
  @ApiProperty() sourceType!: string;
  @ApiProperty({ format: 'uuid' }) sourceId!: string;
  @ApiProperty({ format: 'uuid', nullable: true }) actorUserId!: string | null;
  @ApiProperty({ type: String, nullable: true }) requestId!: string | null;
  @ApiProperty() effectiveAt!: string;
  @ApiProperty() recordedAt!: string;
}

export class StockLedgerListResponseDto {
  @ApiProperty({ type: [StockLedgerResponseDto] })
  data!: StockLedgerResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class RecipeComponentResponseDto {
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty() ingredientName!: string;
  @ApiProperty() baseUnit!: string;
  @ApiProperty() quantity!: number;
}

export class RecipeAdjustmentResponseDto {
  @ApiProperty({ format: 'uuid' }) optionChoiceId!: string;
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty() ingredientName!: string;
  @ApiProperty() baseUnit!: string;
  @ApiProperty() quantityDelta!: number;
}

export class MenuRecipeResponseDto {
  @ApiProperty({ format: 'uuid' }) menuItemId!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ type: [RecipeComponentResponseDto] })
  components!: RecipeComponentResponseDto[];
  @ApiProperty({ type: [RecipeAdjustmentResponseDto] })
  optionAdjustments!: RecipeAdjustmentResponseDto[];
  @ApiProperty() inventoryTracked!: boolean;
}

export class IdempotentPurchaseResponseDto extends PurchaseResponseDto {
  @ApiPropertyOptional() replay?: boolean;
}

export class InventoryForecastItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: IngredientBaseUnit }) unit!: IngredientBaseUnit;
  @ApiProperty({ enum: IngredientBaseUnit }) baseUnit!: IngredientBaseUnit;
  @ApiProperty() currentStock!: number;
  @ApiProperty() lowStockThreshold!: number;
  @ApiProperty({ enum: ['in_stock', 'low_stock', 'out_of_stock'] })
  stockStatus!: 'in_stock' | 'low_stock' | 'out_of_stock';
  @ApiProperty() shelfLifeDays!: number;
  @ApiProperty() coverDays!: number;
  @ApiProperty() group!: string;
  @ApiProperty() reliable!: boolean;
  @ApiProperty({ type: [Number] }) dailyPredictions!: number[];
  @ApiProperty() weeklyTotal!: number;
  @ApiProperty() safetyStock!: number;
  @ApiProperty() targetStock!: number;
  @ApiProperty() suggestedPurchase!: number;
  @ApiProperty() estimatedCostIdr!: number;
  @ApiProperty() note!: string;
}

export class InventoryForecastOverviewResponseDto {
  @ApiProperty() asOfDate!: string;
  @ApiProperty({ type: [String] }) dates!: string[];
  @ApiProperty() horizonDays!: number;
  @ApiProperty({ type: String, nullable: true }) modelVersion!: string | null;
  @ApiProperty() serviceLevel!: number;
  @ApiProperty() totalEstimatedCostIdr!: number;
  @ApiProperty({ type: [InventoryForecastItemDto] })
  items!: InventoryForecastItemDto[];
}
