import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBody,
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { CurrentUser, Roles, SkipCsrf } from '../auth/auth.decorators.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import { requestContext } from '../observability/request-context.js';
import {
  orderIdParamsSchema,
  orderListSchema,
  publicOrderTokenParamsSchema,
  tableTokenParamsSchema,
  createOrderSchema,
  type CreateOrderInput,
  type OrderListInput,
} from './order.schemas.js';
import {
  OrderResponseDto,
  OrderQueueResponseDto,
  StaffOrderDetailResponseDto,
} from './order-response.dto.js';
import { CreateOrderRequestDto } from './order-request.dto.js';
import { OrdersService } from './orders.service.js';

@ApiTags('Public Orders')
@Controller('public/tables')
export class PublicOrderController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post(':tableToken/orders')
  @SkipCsrf()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiBody({ type: CreateOrderRequestDto })
  @ApiEnvelopeResponse(OrderResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createPublicOrder',
    summary: 'Create an order from a table QR token',
  })
  async create(
    @Param({ schema: tableTokenParamsSchema }) params: { tableToken: string },
    @Body({ schema: createOrderSchema }) input: CreateOrderInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const result = await this.ordersService.createPublicOrder(
      params.tableToken,
      input,
      idempotencyKey,
      requestContext.getStore()?.requestId ?? null,
    );
    if (result.replay) response.setHeader('X-Idempotent-Replay', 'true');
    return result.data;
  }
}

@ApiTags('Public Orders')
@Controller('public/orders')
export class PublicOrderTrackingController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get(':orderToken')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(OrderResponseDto)
  @ApiOperation({
    operationId: 'getPublicOrder',
    summary: 'Get public order status',
  })
  get(
    @Param({ schema: publicOrderTokenParamsSchema })
    params: {
      orderToken: string;
    },
  ): Promise<unknown> {
    return this.ordersService.getPublicOrder(
      params.orderToken,
      requestContext.getStore()?.requestId ?? null,
    );
  }
}

@ApiTags('Orders')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.CASHIER)
@Controller('orders')
export class CashierOrderController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @ApiPaginatedResponse(OrderQueueResponseDto)
  @ApiOperation({
    operationId: 'listCashierOrders',
    summary: 'List pending orders for the cashier queue',
  })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: orderListSchema }) input: OrderListInput,
  ) {
    return this.ordersService.listForCashier(
      actor,
      input,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Get(':id')
  @ApiEnvelopeResponse(StaffOrderDetailResponseDto)
  @ApiOperation({
    operationId: 'getCashierOrder',
    summary: 'Get an order detail for the cashier',
  })
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: orderIdParamsSchema }) params: { id: string },
  ): Promise<unknown> {
    return this.ordersService.getForCashier(
      actor,
      params.id,
      requestContext.getStore()?.requestId ?? null,
    );
  }
}
