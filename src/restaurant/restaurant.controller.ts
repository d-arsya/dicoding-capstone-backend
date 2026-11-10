import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import {
  paginationSchema,
  type PaginationInput,
} from '../auth/auth.schemas.js';
import { requestContext } from '../observability/request-context.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import {
  restaurantConfigPatchSchema,
  taxRateCreateSchema,
  taxRateIdParamsSchema,
  type RestaurantConfigPatchInput,
  type TaxRateCreateInput,
} from './restaurant.schemas.js';
import { RestaurantService } from './restaurant.service.js';
import {
  RestaurantConfigResponseDto,
  TaxRateResponseDto,
} from './restaurant-response.dto.js';

@ApiTags('Konfigurasi Restoran')
@ApiCookieAuth('access_token')
@Controller('restaurant-config')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
export class RestaurantController {
  constructor(private readonly restaurantService: RestaurantService) {}

  @Get()
  @ApiEnvelopeResponse(RestaurantConfigResponseDto)
  @ApiOperation({
    operationId: 'getRestaurantConfig',
    summary: 'Get restaurant configuration',
  })
  getConfig() {
    return this.restaurantService.getConfig();
  }

  @Patch()
  @ApiEnvelopeResponse(RestaurantConfigResponseDto)
  @ApiOperation({
    operationId: 'updateRestaurantConfig',
    summary: 'Update restaurant configuration',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        city: { type: 'string' },
        timezone: { type: 'string', example: 'Asia/Jakarta' },
        qrBaseUrl: { type: 'string', format: 'uri' },
      },
      minProperties: 1,
    },
  })
  updateConfig(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: restaurantConfigPatchSchema })
    input: RestaurantConfigPatchInput,
  ) {
    return this.restaurantService.updateConfig(
      actor,
      input,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Get('tax-rates')
  @ApiPaginatedResponse(TaxRateResponseDto)
  @ApiOperation({
    operationId: 'listTaxRates',
    summary: 'List tax rate history',
  })
  listTaxRates(
    @Query({ schema: paginationSchema }) pagination: PaginationInput,
  ) {
    return this.restaurantService.listTaxRates(
      pagination.page,
      pagination.limit,
    );
  }

  @Post('tax-rates')
  @ApiEnvelopeResponse(TaxRateResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'createTaxRate',
    summary: 'Schedule a tax rate',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        rateBps: { type: 'integer' },
        effectiveFrom: { type: 'string', format: 'date-time' },
      },
      required: ['rateBps'],
    },
  })
  createTaxRate(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: taxRateCreateSchema }) input: TaxRateCreateInput,
  ) {
    return this.restaurantService.createTaxRate(
      actor,
      input,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Post('tax-rates/:id/cancel')
  @HttpCode(200)
  @ApiEnvelopeResponse(TaxRateResponseDto)
  @ApiOperation({
    operationId: 'cancelTaxRate',
    summary: 'Cancel a future tax rate',
  })
  cancelTaxRate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: taxRateIdParamsSchema }) params: { id: string },
  ) {
    return this.restaurantService.cancelTaxRate(
      actor,
      params.id,
      requestContext.getStore()?.requestId ?? null,
    );
  }
}
