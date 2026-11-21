import { ApiProperty } from '@nestjs/swagger';

export class ProofUploadResponseDto {
  @ApiProperty() uploadUrl!: string;
  @ApiProperty() storageKey!: string;
  @ApiProperty({ example: { 'Content-Type': 'image/jpeg' } })
  requiredHeaders!: Record<string, string>;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class PaymentProofResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() attemptNumber!: number;
  @ApiProperty({
    enum: ['pending_verification', 'accepted', 'rejected', 'cancelled'],
  })
  status!: string;
  @ApiProperty({ type: String, nullable: true }) rejectionCode!: string | null;
  @ApiProperty({ type: String, nullable: true }) rejectionNote!: string | null;
  @ApiProperty({ format: 'date-time' }) submittedAt!: string;
}

export class RealtimeCredentialsResponseDto {
  @ApiProperty() url!: string;
  @ApiProperty() connectionToken!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ type: 'array', items: { type: 'object' } })
  subscriptions!: Array<{ channel: string; token: string }>;
}

export class PaymentSettlementResponseDto {
  @ApiProperty({ format: 'uuid' }) orderId!: string;
  @ApiProperty({ enum: ['paid'] }) status!: string;
  @ApiProperty({ enum: ['paid'] }) paymentStatus!: string;
  @ApiProperty({ type: Number, nullable: true, example: 12000 })
  actualHpp!: number | null;
  @ApiProperty() hppComplete!: boolean;
}

export class PaymentProofRejectionResponseDto {
  @ApiProperty({ format: 'uuid' }) orderId!: string;
  @ApiProperty({
    enum: [
      'pending_payment',
      'paid',
      'processing',
      'ready',
      'delivered',
      'expired',
    ],
  })
  status!: string;
  @ApiProperty({ enum: ['rejected', 'expired'] })
  paymentStatus!: string;
  @ApiProperty({ type: PaymentProofResponseDto })
  attempt!: PaymentProofResponseDto;
}

export class PaymentProofAccessResponseDto {
  @ApiProperty({ format: 'uri' }) url!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class OrderTransitionResponseDto {
  @ApiProperty({ format: 'uuid' }) orderId!: string;
  @ApiProperty({ enum: ['processing', 'ready', 'delivered'] })
  status!: string;
}
