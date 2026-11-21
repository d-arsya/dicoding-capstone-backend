import { ApiProperty } from '@nestjs/swagger';

export class ReportingPeriodDto {
  @ApiProperty({ format: 'date' }) from!: string;
  @ApiProperty({ format: 'date' }) to!: string;
  @ApiProperty({ example: 'Asia/Jakarta' }) timezone!: string;
  @ApiProperty({ format: 'date-time' }) generatedAt!: string;
}

export class ReportingPaymentBreakdownDto {
  @ApiProperty({ enum: ['cash', 'qris'] }) method!: string;
  @ApiProperty() orderCount!: number;
  @ApiProperty() amount!: number;
}

export class ReportingDailySaleDto {
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty() paidOrderCount!: number;
  @ApiProperty() salesBeforeTax!: number;
}

export class ReportingTaxRateDto {
  @ApiProperty() rateBps!: number;
  @ApiProperty() orderCount!: number;
  @ApiProperty() subtotal!: number;
  @ApiProperty() taxAmount!: number;
}

export class ReportingHppDto {
  @ApiProperty() completeOrderCount!: number;
  @ApiProperty() incompleteOrderCount!: number;
  @ApiProperty() coveredSalesBeforeTax!: number;
  @ApiProperty() actualHpp!: number;
  @ApiProperty() estimatedGrossProfit!: number;
  @ApiProperty() orderCoverageBps!: number;
  @ApiProperty() salesCoverageBps!: number;
}

export class ReportingFinanceDto {
  @ApiProperty() paidOrderCount!: number;
  @ApiProperty() salesBeforeTax!: number;
  @ApiProperty() taxCollected!: number;
  @ApiProperty() totalCollected!: number;
  @ApiProperty({ type: [ReportingPaymentBreakdownDto] })
  paymentBreakdown!: ReportingPaymentBreakdownDto[];
  @ApiProperty({ type: [ReportingDailySaleDto] })
  dailySales!: ReportingDailySaleDto[];
  @ApiProperty({ type: [ReportingTaxRateDto] })
  taxRecap!: ReportingTaxRateDto[];
  @ApiProperty({ type: ReportingHppDto }) hpp!: ReportingHppDto;
}

export class ReportingTopItemDto {
  @ApiProperty({ format: 'uuid' }) menuItemId!: string;
  @ApiProperty() menuName!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty() salesBeforeTax!: number;
}

export class ReportingShiftSummaryDto {
  @ApiProperty() closedCount!: number;
  @ApiProperty() cashSales!: number;
  @ApiProperty() qrisSales!: number;
  @ApiProperty() transactionCount!: number;
  @ApiProperty() totalVariance!: number;
}

export class ReportingPurchaseSummaryDto {
  @ApiProperty() receivedCount!: number;
  @ApiProperty() totalCost!: number;
}

export class ReportingOpnameSummaryDto {
  @ApiProperty() postedCount!: number;
  @ApiProperty() gainCost!: number;
  @ApiProperty() lossCost!: number;
  @ApiProperty() netCostDelta!: number;
}

export class ReportingCriticalIngredientDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['gram', 'milliliter', 'piece'] }) baseUnit!: string;
  @ApiProperty() validQuantity!: number;
  @ApiProperty() lowStockThreshold!: number;
  @ApiProperty({ enum: ['out_of_stock', 'low_stock'] }) status!: string;
}

export class ReportingExpiryBatchDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty() ingredientName!: string;
  @ApiProperty() baseUnit!: string;
  @ApiProperty({ format: 'date' }) expiresOn!: string;
  @ApiProperty() remainingQuantity!: number;
  @ApiProperty() remainingCost!: number;
}

export class ReportingExpirySummaryDto {
  @ApiProperty() batchCount!: number;
  @ApiProperty() ingredientCount!: number;
  @ApiProperty() remainingCost!: number;
  @ApiProperty({ type: [ReportingExpiryBatchDto] })
  batches!: ReportingExpiryBatchDto[];
}

export class ReportingInventoryDto {
  @ApiProperty({ format: 'date-time' }) asOf!: string;
  @ApiProperty() criticalCount!: number;
  @ApiProperty({ type: [ReportingCriticalIngredientDto] })
  criticalIngredients!: ReportingCriticalIngredientDto[];
  @ApiProperty({ type: ReportingExpirySummaryDto })
  expired!: ReportingExpirySummaryDto;
  @ApiProperty({ type: ReportingExpirySummaryDto })
  expiringSoon!: ReportingExpirySummaryDto;
}

export class ReportingOverviewResponseDto {
  @ApiProperty({ type: ReportingPeriodDto }) period!: ReportingPeriodDto;
  @ApiProperty({ type: ReportingFinanceDto }) finance!: ReportingFinanceDto;
  @ApiProperty({ type: [ReportingTopItemDto] })
  topItems!: ReportingTopItemDto[];
  @ApiProperty({ type: ReportingShiftSummaryDto })
  shifts!: ReportingShiftSummaryDto;
  @ApiProperty({ type: ReportingPurchaseSummaryDto })
  purchases!: ReportingPurchaseSummaryDto;
  @ApiProperty({ type: ReportingOpnameSummaryDto })
  stockOpname!: ReportingOpnameSummaryDto;
  @ApiProperty({ type: ReportingInventoryDto })
  inventory!: ReportingInventoryDto;
}

export class ReportingShiftActorDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() displayName!: string;
}

export class ReportingShiftDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: ReportingShiftActorDto })
  openedBy!: ReportingShiftActorDto;
  @ApiProperty({ type: ReportingShiftActorDto })
  closedBy!: ReportingShiftActorDto;
  @ApiProperty({ format: 'date-time' }) openedAt!: string;
  @ApiProperty({ format: 'date-time' }) closedAt!: string;
  @ApiProperty() openingCash!: number;
  @ApiProperty() cashSales!: number;
  @ApiProperty() qrisSales!: number;
  @ApiProperty() totalSales!: number;
  @ApiProperty() transactionCount!: number;
  @ApiProperty() expectedCash!: number;
  @ApiProperty() countedCash!: number;
  @ApiProperty() variance!: number;
}
