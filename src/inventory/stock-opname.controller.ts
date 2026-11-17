import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import { requestContext } from '../observability/request-context.js';
import { StockOpnameResponseDto } from './stock-opname-response.dto.js';
import {
  stockOpnameCountSchema,
  stockOpnameCreateSchema,
  stockOpnameIdParamsSchema,
  stockOpnameLineParamsSchema,
  stockOpnameLineUpdateSchema,
  stockOpnameListSchema,
  stockOpnameTransitionSchema,
  type StockOpnameCountInput,
  type StockOpnameCreateInput,
  type StockOpnameLineUpdateInput,
  type StockOpnameListInput,
  type StockOpnameTransitionInput,
} from './stock-opname.schemas.js';
import { StockOpnameService } from './stock-opname.service.js';

@ApiTags('Stock Opname')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@Controller('stock-opnames')
export class StockOpnameController {
  constructor(private readonly service: StockOpnameService) {}

  @Get()
  @ApiPaginatedResponse(StockOpnameResponseDto)
  @ApiOperation({
    operationId: 'listStockOpnames',
    summary: 'List stock opname history',
  })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: stockOpnameListSchema }) input: StockOpnameListInput,
  ) {
    return this.service.list(actor.tenantId, input);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(StockOpnameResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createStockOpname',
    summary: 'Start a stock count',
  })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: stockOpnameCreateSchema }) input: StockOpnameCreateInput,
  ) {
    return this.service.create(actor, input, this.requestId());
  }

  @Get(':id')
  @ApiEnvelopeResponse(StockOpnameResponseDto)
  @ApiOperation({
    operationId: 'getStockOpname',
    summary: 'Get stock opname detail',
  })
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: stockOpnameIdParamsSchema }) params: { id: string },
  ) {
    return this.service.get(actor.tenantId, params.id);
  }

  @Put(':id/lines/:ingredientId/count')
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(StockOpnameResponseDto)
  @ApiOperation({
    operationId: 'countStockOpnameLine',
    summary: 'Save a physical count',
  })
  count(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: stockOpnameLineParamsSchema })
    params: {
      id: string;
      ingredientId: string;
    },
    @Body({ schema: stockOpnameCountSchema }) input: StockOpnameCountInput,
  ) {
    return this.service.count(actor, params.id, params.ingredientId, input);
  }

  @Patch(':id/lines/:ingredientId')
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(StockOpnameResponseDto)
  @ApiOperation({
    operationId: 'updateStockOpnameLine',
    summary: 'Update adjustment metadata',
  })
  updateLine(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: stockOpnameLineParamsSchema })
    params: {
      id: string;
      ingredientId: string;
    },
    @Body({ schema: stockOpnameLineUpdateSchema })
    input: StockOpnameLineUpdateInput,
  ) {
    return this.service.updateLine(
      actor,
      params.id,
      params.ingredientId,
      input,
    );
  }

  @Post(':id/post')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiEnvelopeResponse(StockOpnameResponseDto)
  @ApiOperation({
    operationId: 'postStockOpname',
    summary: 'Post stock adjustments',
  })
  async post(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: stockOpnameIdParamsSchema }) params: { id: string },
    @Body({ schema: stockOpnameTransitionSchema })
    input: StockOpnameTransitionInput,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.service.post(
      actor,
      params.id,
      input,
      key,
      this.requestId(),
    );
    if ('replay' in result) {
      response.setHeader('X-Idempotent-Replay', 'true');
      return result.data;
    }
    return result;
  }

  @Post(':id/cancel')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @ApiEnvelopeResponse(StockOpnameResponseDto)
  @ApiOperation({
    operationId: 'cancelStockOpname',
    summary: 'Cancel a stock count',
  })
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: stockOpnameIdParamsSchema }) params: { id: string },
    @Body({ schema: stockOpnameTransitionSchema })
    input: StockOpnameTransitionInput,
  ) {
    return this.service.cancel(actor, params.id, input, this.requestId());
  }

  private requestId() {
    return requestContext.getStore()?.requestId ?? null;
  }
}
