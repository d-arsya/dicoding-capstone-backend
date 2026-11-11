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
  @ApiProperty({ enum: ['pending_verification', 'accepted', 'rejected'] })
  status!: string;
  @ApiProperty({ nullable: true }) rejectionCode!: string | null;
  @ApiProperty({ nullable: true }) rejectionNote!: string | null;
  @ApiProperty({ format: 'date-time' }) submittedAt!: string;
}

export class RealtimeCredentialsResponseDto {
  @ApiProperty() url!: string;
  @ApiProperty() connectionToken!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ type: 'array', items: { type: 'object' } })
  subscriptions!: Array<{ channel: string; token: string }>;
}
