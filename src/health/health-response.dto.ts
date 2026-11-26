import { ApiProperty } from '@nestjs/swagger';
import { ApiMetaDto } from '../common/api-response.dto.js';
import type { ApiError } from '../common/api-response.js';

export class IntegrationHealthDto {
  @ApiProperty({ enum: ['up', 'down', 'disabled'], example: 'up' })
  status!: 'up' | 'down' | 'disabled';

  @ApiProperty({ example: '2026-11-10T00:00:00.000Z' })
  checkedAt!: string;

  @ApiProperty({ required: false, example: 80 })
  latencyMs?: number;

  @ApiProperty({ required: false, example: 'BREVO_UNAVAILABLE' })
  errorCode?: string;

  @ApiProperty({ required: false, example: 'WORKING' })
  providerStatus?: string;
}

export class IntegrationHealthMapDto {
  @ApiProperty({ type: IntegrationHealthDto })
  database!: IntegrationHealthDto;

  @ApiProperty({ type: IntegrationHealthDto })
  brevo!: IntegrationHealthDto;

  @ApiProperty({ type: IntegrationHealthDto })
  centrifugo!: IntegrationHealthDto;

  @ApiProperty({ type: IntegrationHealthDto })
  s3!: IntegrationHealthDto;

  @ApiProperty({ type: IntegrationHealthDto })
  waha!: IntegrationHealthDto;

  @ApiProperty({ type: IntegrationHealthDto })
  ai!: IntegrationHealthDto;
}

export class HealthDataDto {
  @ApiProperty({ enum: ['ok'], example: 'ok' })
  status!: 'ok';

  @ApiProperty({ example: '0.2.0' })
  version!: string;

  @ApiProperty({ type: String, nullable: true, example: 'abc123' })
  commitSha!: string | null;

  @ApiProperty({ type: IntegrationHealthMapDto })
  integrations!: IntegrationHealthMapDto;
}

export class HealthResponseDto {
  @ApiProperty({ enum: [true], example: true })
  success!: true;

  @ApiProperty({ type: HealthDataDto })
  data!: HealthDataDto;

  @ApiProperty({ type: ApiMetaDto, nullable: true, example: null })
  meta!: ApiMetaDto | null;

  @ApiProperty({
    oneOf: [
      { type: 'object', additionalProperties: true },
      { type: 'array', items: {} },
      { type: 'string' },
    ],
    nullable: true,
    example: null,
  })
  error!: ApiError;
}
