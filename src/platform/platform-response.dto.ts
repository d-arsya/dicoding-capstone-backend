import { ApiProperty } from '@nestjs/swagger';
import { UserStatus } from '../auth/auth.types.js';
import { TenantStatus } from '../restaurant/entities/restaurant-config.entity.js';

export class PlatformTenantOwnerResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'email' })
  email!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty({ enum: UserStatus })
  status!: UserStatus;

  @ApiProperty()
  mustChangePassword!: boolean;
}

export class PlatformTenantResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  hostname!: string;

  @ApiProperty({ enum: TenantStatus })
  status!: TenantStatus;

  @ApiProperty()
  city!: string;

  @ApiProperty()
  timezone!: string;

  @ApiProperty({ format: 'uri' })
  qrBaseUrl!: string;

  @ApiProperty()
  orderExpiryMinutes!: number;

  @ApiProperty({ type: PlatformTenantOwnerResponseDto, nullable: true })
  owner!: PlatformTenantOwnerResponseDto | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class PlatformTenantSummaryResponseDto {
  @ApiProperty()
  total!: number;

  @ApiProperty()
  active!: number;

  @ApiProperty()
  pending!: number;

  @ApiProperty()
  inactive!: number;

  @ApiProperty({ type: [String] })
  cities!: string[];
}

export class PlatformTenantActivityResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  operatorEmail!: string;

  @ApiProperty()
  action!: string;

  @ApiProperty({ type: String, nullable: true })
  requestId!: string | null;

  @ApiProperty({ type: 'object', additionalProperties: true })
  metadata!: Record<string, unknown>;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class PlatformTenantSettlementSummaryResponseDto {
  @ApiProperty({ example: 10000000 })
  totalGrossSales!: number;

  @ApiProperty({ example: 70000 })
  totalProviderMdr!: number;

  @ApiProperty({ example: 35000 })
  totalCustomerFees!: number;

  @ApiProperty({ example: 70000 })
  totalMdrDeducted!: number;

  @ApiProperty({ example: 9930000 })
  totalNetPayable!: number;

  @ApiProperty({ example: 5000000 })
  totalPaidOut!: number;

  @ApiProperty({ example: 4930000 })
  remainingPayableBalance!: number;
}

export class PlatformTenantPayoutResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  tenantId!: string;

  @ApiProperty({ example: 1000000 })
  transferAmount!: number;

  @ApiProperty({ example: 2500 })
  disbursementFee!: number;

  @ApiProperty({ example: 1002500 })
  totalDeducted!: number;

  @ApiProperty({ example: '2026-11-27' })
  transferDate!: string;

  @ApiProperty()
  proofUrl!: string;

  @ApiProperty({ example: 'BCA' })
  bankName!: string;

  @ApiProperty({ example: '1234567890' })
  accountNumber!: string;

  @ApiProperty({ example: 'Banyu Bening Resto' })
  accountHolderName!: string;

  @ApiProperty({ type: String, nullable: true })
  referenceNumber!: string | null;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}
