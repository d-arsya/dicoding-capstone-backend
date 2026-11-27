import { ApiProperty } from '@nestjs/swagger';
import { ApiMetaDto } from '../common/api-response.dto.js';
import { QrisInstructionResponseDto } from './qris-response.dto.js';
import type {
  HalalStatus,
  RestaurantFacility,
} from './entities/restaurant-info.entity.js';
import { HALAL_STATUSES, RESTAURANT_FACILITIES } from './restaurant.schemas.js';

export class TaxRateResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 1100 }) rateBps!: number;
  @ApiProperty({ example: '2026-11-10T00:00:00.000Z' }) effectiveFrom!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: string | null;
}

export class RestaurantConfigResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Banyu Bening Resto' }) name!: string;
  @ApiProperty({ example: 'Salatiga' }) city!: string;
  @ApiProperty({ example: 'Asia/Jakarta' }) timezone!: string;
  @ApiProperty({ example: 'https://banyubening.vercel.app/menu' })
  qrBaseUrl!: string;
  @ApiProperty({ example: 15, minimum: 5, maximum: 120 })
  orderExpiryMinutes!: number;
  @ApiProperty() chatbotEnabled!: boolean;
  @ApiProperty({ maxLength: 4000 }) chatbotKnowledge!: string;
  @ApiProperty({ enum: ['manual_proof', 'midtrans'], default: 'manual_proof' })
  qrisMode!: string;
  @ApiProperty({ enum: ['platform', 'custom'], default: 'platform' })
  midtransCredentialMode!: string;
  @ApiProperty({ type: String, nullable: true })
  midtransServerKeyMasked!: string | null;
  @ApiProperty({ type: String, nullable: true })
  midtransClientKey!: string | null;
  @ApiProperty({ default: false })
  midtransIsProduction!: boolean;
  @ApiProperty({
    enum: ['absorb', 'pass_to_customer'],
    default: 'absorb',
  })
  qrisMdrHandling!: string;
  @ApiProperty({ type: QrisInstructionResponseDto, nullable: true })
  qris!: QrisInstructionResponseDto | null;
  @ApiProperty({ type: TaxRateResponseDto, nullable: true })
  activeTaxRate!: TaxRateResponseDto | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

export class OpeningSessionDto {
  @ApiProperty({ example: '10:00' }) open!: string;
  @ApiProperty({
    example: '22:00',
    description: 'Lebih kecil dari open berarti lewat tengah malam',
  })
  close!: string;
}

/** Kunci hari yang tidak ada = belum diisi; array kosong = tutup. */
export class WeeklyHoursDto {
  @ApiProperty({ type: [OpeningSessionDto], required: false })
  mon?: OpeningSessionDto[];
  @ApiProperty({ type: [OpeningSessionDto], required: false })
  tue?: OpeningSessionDto[];
  @ApiProperty({ type: [OpeningSessionDto], required: false })
  wed?: OpeningSessionDto[];
  @ApiProperty({ type: [OpeningSessionDto], required: false })
  thu?: OpeningSessionDto[];
  @ApiProperty({ type: [OpeningSessionDto], required: false })
  fri?: OpeningSessionDto[];
  @ApiProperty({ type: [OpeningSessionDto], required: false })
  sat?: OpeningSessionDto[];
  @ApiProperty({ type: [OpeningSessionDto], required: false })
  sun?: OpeningSessionDto[];
}

export class ClosureDto {
  @ApiProperty({ example: '2026-12-25' }) date!: string;
  @ApiProperty({ example: 'Natal', maxLength: 80 }) note!: string;
}

export class RestaurantInfoResponseDto {
  @ApiProperty({ type: WeeklyHoursDto }) weeklyHours!: WeeklyHoursDto;
  @ApiProperty({ type: [ClosureDto] }) closures!: ClosureDto[];
  @ApiProperty({ type: String, nullable: true, maxLength: 64 })
  wifiSsid!: string | null;
  @ApiProperty({ type: String, nullable: true, maxLength: 64 })
  wifiPassword!: string | null;
  @ApiProperty() wifiPasswordHidden!: boolean;
  @ApiProperty({ type: Boolean, nullable: true })
  reservationAccepted!: boolean | null;
  @ApiProperty({ type: String, nullable: true, maxLength: 40 })
  reservationContact!: string | null;
  @ApiProperty({ maxLength: 300 }) reservationNote!: string;
  @ApiProperty({ enum: HALAL_STATUSES }) halalStatus!: HalalStatus;
  @ApiProperty({ type: Boolean, nullable: true })
  takeawayAvailable!: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true })
  outsideFoodAllowed!: boolean | null;
  @ApiProperty({ maxLength: 300 }) policyNote!: string;
  @ApiProperty({ enum: RESTAURANT_FACILITIES, isArray: true })
  facilities!: RestaurantFacility[];
  @ApiProperty({ maxLength: 200 }) facilityNote!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  updatedAt!: string | null;
}

export class TaxRateListResponseDto {
  @ApiProperty({ type: [TaxRateResponseDto] }) data!: TaxRateResponseDto[];
  @ApiProperty({ type: ApiMetaDto }) meta!: ApiMetaDto;
}

export class TenantPayoutItemResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 1000000 }) transferAmount!: number;
  @ApiProperty({ example: 2500 }) disbursementFee!: number;
  @ApiProperty({ example: 1002500 }) totalDeducted!: number;
  @ApiProperty({ example: '2026-11-27' }) transferDate!: string;
  @ApiProperty() proofUrl!: string;
  @ApiProperty({ example: 'BCA' }) bankName!: string;
  @ApiProperty({ example: '1234567890' }) accountNumber!: string;
  @ApiProperty({ example: 'Banyu Bening' }) accountHolderName!: string;
  @ApiProperty({ type: String, nullable: true }) referenceNumber!:
    string | null;
  @ApiProperty({ type: String, nullable: true }) notes!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class TenantPayoutSummaryResponseDto {
  @ApiProperty({ example: 10000000 }) totalGrossSales!: number;
  @ApiProperty({ example: 70000 }) totalProviderMdr!: number;
  @ApiProperty({ example: 35000 }) totalCustomerFees!: number;
  @ApiProperty({ example: 70000 }) totalMdrDeducted!: number;
  @ApiProperty({ example: 9930000 }) totalNetPayable!: number;
  @ApiProperty({ example: 5000000 }) totalPaidOut!: number;
  @ApiProperty({ example: 4930000 }) remainingPayableBalance!: number;
}

export class TenantPayoutsOverviewResponseDto {
  @ApiProperty({ type: TenantPayoutSummaryResponseDto })
  summary!: TenantPayoutSummaryResponseDto;

  @ApiProperty({ type: [TenantPayoutItemResponseDto] })
  payouts!: TenantPayoutItemResponseDto[];
}
