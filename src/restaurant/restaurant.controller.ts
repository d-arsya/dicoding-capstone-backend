import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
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
  restaurantInfoPutSchema,
  qrisImageConfirmSchema,
  qrisImageUploadSchema,
  taxRateCreateSchema,
  taxRateIdParamsSchema,
  type RestaurantConfigPatchInput,
  type RestaurantInfoPutInput,
  type QrisImageConfirmInput,
  type QrisImageUploadInput,
  type TaxRateCreateInput,
} from './restaurant.schemas.js';
import { RestaurantService } from './restaurant.service.js';
import {
  RestaurantConfigResponseDto,
  RestaurantInfoResponseDto,
  TaxRateResponseDto,
  TenantPayoutsOverviewResponseDto,
} from './restaurant-response.dto.js';
import { QrisImageUploadResponseDto } from './qris-response.dto.js';
import { ActionResultDto } from '../common/api-response.dto.js';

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
  getConfig(@CurrentUser() actor: AuthenticatedUser) {
    return this.restaurantService.getConfig(actor.tenantId);
  }

  @Patch()
  @ApiEnvelopeResponse(RestaurantConfigResponseDto)
  @ApiOperation({
    operationId: 'updateRestaurantConfig',
    summary: 'Update restaurant configuration',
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

  @Get('info')
  @ApiEnvelopeResponse(RestaurantInfoResponseDto)
  @ApiOperation({
    operationId: 'getRestaurantInfo',
    summary: 'Get structured restaurant info used by the chatbot',
  })
  getInfo(@CurrentUser() actor: AuthenticatedUser) {
    return this.restaurantService.getInfo(actor.tenantId);
  }

  @Put('info')
  @ApiEnvelopeResponse(RestaurantInfoResponseDto)
  @ApiOperation({
    operationId: 'putRestaurantInfo',
    summary: 'Replace structured restaurant info used by the chatbot',
  })
  putInfo(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: restaurantInfoPutSchema }) input: RestaurantInfoPutInput,
  ) {
    return this.restaurantService.putInfo(
      actor,
      input,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Post('qris-image-upload')
  @HttpCode(200)
  @ApiEnvelopeResponse(QrisImageUploadResponseDto)
  @ApiOperation({
    operationId: 'createQrisImageUpload',
    summary: 'Create a presigned QRIS image upload URL',
  })
  createQrisImageUpload(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: qrisImageUploadSchema }) input: QrisImageUploadInput,
  ) {
    return this.restaurantService.createQrisImageUpload(
      actor,
      input,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Post('qris-image-confirm')
  @HttpCode(200)
  @ApiEnvelopeResponse(RestaurantConfigResponseDto)
  @ApiOperation({
    operationId: 'confirmQrisImage',
    summary: 'Verify and attach a QRIS image',
  })
  confirmQrisImage(
    @CurrentUser() actor: AuthenticatedUser,
    @Body({ schema: qrisImageConfirmSchema }) input: QrisImageConfirmInput,
  ) {
    return this.restaurantService.confirmQrisImage(
      actor,
      input,
      requestContext.getStore()?.requestId ?? null,
    );
  }

  @Delete('qris-image')
  @HttpCode(200)
  @ApiEnvelopeResponse(ActionResultDto)
  @ApiOperation({
    operationId: 'removeQrisImage',
    summary: 'Remove the active QRIS image',
  })
  removeQrisImage(@CurrentUser() actor: AuthenticatedUser) {
    return this.restaurantService.removeQrisImage(
      actor,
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
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: paginationSchema }) pagination: PaginationInput,
  ) {
    return this.restaurantService.listTaxRates(
      actor.tenantId,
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

  @Get('payouts')
  @ApiEnvelopeResponse(TenantPayoutsOverviewResponseDto)
  @ApiOperation({
    operationId: 'getTenantPayouts',
    summary:
      'Melihat ringkasan penyelesaian dan riwayat transfer dana (Payouts)',
  })
  getPayouts(@CurrentUser() actor: AuthenticatedUser) {
    return this.restaurantService.getTenantPayouts(actor.tenantId);
  }
}
