import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import {
  ActionResultDto,
  ApiErrorResponseDto,
  ApiMetaDto,
} from './api-response.dto.js';

interface ApiEnvelopeOptions {
  status?: number;
  description?: string;
  isArray?: boolean;
}

const errorSchema = {
  oneOf: [
    { type: 'object', additionalProperties: true },
    { type: 'array', items: {} },
    { type: 'string' },
  ],
  nullable: true,
  example: null,
};

function envelopeSchema(model: Type<unknown>, isArray: boolean) {
  return {
    type: 'object',
    required: ['success', 'data', 'meta', 'error'],
    properties: {
      success: { type: 'boolean', enum: [true], example: true },
      data: isArray
        ? { type: 'array', items: { $ref: getSchemaPath(model) } }
        : { $ref: getSchemaPath(model) },
      meta: isArray
        ? { $ref: getSchemaPath(ApiMetaDto) }
        : { type: 'object', nullable: true, example: null },
      error: errorSchema,
    },
  };
}

export function ApiEnvelopeResponse(
  model: Type<unknown>,
  options: ApiEnvelopeOptions = {},
) {
  return applyDecorators(
    ApiExtraModels(model, ApiMetaDto, ApiErrorResponseDto, ActionResultDto),
    ApiResponse({
      status: options.status ?? 200,
      ...(options.description === undefined
        ? {}
        : { description: options.description }),
      schema: envelopeSchema(model, options.isArray ?? false),
    }),
  );
}

export function ApiPaginatedResponse(
  model: Type<unknown>,
  options: Omit<ApiEnvelopeOptions, 'isArray'> = {},
) {
  return ApiEnvelopeResponse(model, { ...options, isArray: true });
}
