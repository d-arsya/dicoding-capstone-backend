import { ApiProperty } from '@nestjs/swagger';

export class StockOpnameActorDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() displayName!: string;
}

export class StockOpnameLineResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) ingredientId!: string;
  @ApiProperty() ingredientName!: string;
  @ApiProperty({ enum: ['gram', 'milliliter', 'piece'] }) baseUnit!: string;
  @ApiProperty() requiresExpiry!: boolean;
  @ApiProperty() initialValidQuantity!: number;
  @ApiProperty() initialExpiredQuantity!: number;
  @ApiProperty({ type: Number, nullable: true }) countedAgainstQuantity!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) countedQuantity!:
    number | null;
  @ApiProperty({ type: Number, nullable: true }) variance!: number | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: Number, nullable: true }) gainTotalCost!: number | null;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  gainExpiresOn!: string | null;
  @ApiProperty({ type: Number, nullable: true }) costDelta!: number | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  countedAt!: string | null;
}

export class StockOpnameTotalsDto {
  @ApiProperty() ingredientCount!: number;
  @ApiProperty() countedCount!: number;
  @ApiProperty() adjustedCount!: number;
  @ApiProperty() lossCost!: number;
  @ApiProperty() gainCost!: number;
  @ApiProperty() netCostDelta!: number;
}

export class StockOpnameResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['counting', 'posted', 'cancelled'] }) status!: string;
  @ApiProperty({ enum: ['full', 'selected'] }) scope!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ type: StockOpnameActorDto }) startedBy!: StockOpnameActorDto;
  @ApiProperty({ type: StockOpnameActorDto, nullable: true })
  postedBy!: StockOpnameActorDto | null;
  @ApiProperty({ type: StockOpnameActorDto, nullable: true })
  cancelledBy!: StockOpnameActorDto | null;
  @ApiProperty({ format: 'date-time' }) startedAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  postedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: string | null;
  @ApiProperty({ type: StockOpnameTotalsDto }) totals!: StockOpnameTotalsDto;
  @ApiProperty({ type: [StockOpnameLineResponseDto] })
  lines!: StockOpnameLineResponseDto[];
}
