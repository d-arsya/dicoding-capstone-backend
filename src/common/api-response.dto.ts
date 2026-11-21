import { ApiProperty } from '@nestjs/swagger';
import type { ApiError, ApiMeta } from './api-response.js';

export class ApiMetaDto implements ApiMeta {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  limit!: number;

  @ApiProperty({ example: 100 })
  total!: number;
}

export class ActionResultDto {
  @ApiProperty({ example: true })
  reset?: boolean;

  @ApiProperty({ example: true })
  revoked?: boolean;

  @ApiProperty({ example: true })
  removed?: boolean;
}

export class ApiErrorResponseDto {
  @ApiProperty({ enum: [false], example: false })
  success!: false;

  @ApiProperty({ type: 'object', additionalProperties: false, example: {} })
  data!: Record<string, never>;

  @ApiProperty({ type: ApiMetaDto, nullable: true, example: null })
  meta!: ApiMetaDto | null;

  @ApiProperty({
    oneOf: [
      { type: 'object', additionalProperties: true },
      { type: 'array', items: {} },
      { type: 'string' },
    ],
    nullable: true,
    example: { message: 'Layanan tidak tersedia' },
  })
  error!: ApiError;
}
