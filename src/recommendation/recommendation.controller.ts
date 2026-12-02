import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Roles, SkipCsrf } from '../auth/auth.decorators.js';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import { ApiEnvelopeResponse } from '../common/api-response.swagger.js';
import { requestContext } from '../observability/request-context.js';
import { tableTokenParamsSchema } from '../orders/order.schemas.js';
import {
  RecommendationEventsResponseDto,
  RecommendationResponseDto,
  RecommendationSettingsResponseDto,
} from './recommendation-response.dto.js';
import { RecommendationEventsService } from './recommendation-events.service.js';
import { RecommendationSettingsService } from './recommendation-settings.service.js';
import { RecommendationService } from './recommendation.service.js';
import {
  cashierRecommendationQuerySchema,
  categoryRoleSchema,
  menuRecommendationSchema,
  publicRecommendationQuerySchema,
  recommendationEventsSchema,
  recommendationIdParamsSchema,
  type CashierRecommendationQuery,
  type CategoryRoleInput,
  type MenuRecommendationInput,
  type PublicRecommendationQuery,
  type RecommendationEventsInput,
} from './recommendation.schemas.js';

/**
 * Kurasi rekomendasi menu. Owner melihat; perubahan oleh Admin, sama dengan
 * pengelolaan katalog.
 */
@ApiTags('Rekomendasi')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
@Controller('recommendation-settings')
export class RecommendationSettingsController {
  constructor(private readonly settings: RecommendationSettingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(RecommendationSettingsResponseDto)
  @ApiOperation({
    operationId: 'getRecommendationSettings',
    summary: 'Get category roles, featured menus, and companions',
  })
  get(@CurrentUser() actor: AuthenticatedUser) {
    return this.settings.get(actor.tenantId);
  }

  @Patch('categories/:id')
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(RecommendationSettingsResponseDto)
  @ApiOperation({
    operationId: 'setRecommendationCategoryRole',
    summary: 'Set the recommendation role of a category',
  })
  setCategoryRole(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: recommendationIdParamsSchema }) params: { id: string },
    @Body({ schema: categoryRoleSchema }) input: CategoryRoleInput,
  ) {
    return this.settings.setCategoryRole(actor, params.id, input, requestId());
  }

  @Put('menu-items/:id')
  @Roles(UserRole.ADMIN)
  @ApiEnvelopeResponse(RecommendationSettingsResponseDto)
  @ApiOperation({
    operationId: 'setRecommendationMenu',
    summary: 'Set featured flag and companions of a menu item',
  })
  setMenu(
    @CurrentUser() actor: AuthenticatedUser,
    @Param({ schema: recommendationIdParamsSchema }) params: { id: string },
    @Body({ schema: menuRecommendationSchema }) input: MenuRecommendationInput,
  ) {
    return this.settings.setMenu(actor, params.id, input, requestId());
  }
}

/** Rekomendasi untuk pelanggan di halaman menu QR; tenant dari token meja. */
@ApiTags('Public Recommendations')
@Controller('public/tables')
export class PublicRecommendationController {
  constructor(
    private readonly recommendations: RecommendationService,
    private readonly events: RecommendationEventsService,
  ) {}

  @Post(':tableToken/recommendations/events')
  @SkipCsrf()
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiEnvelopeResponse(RecommendationEventsResponseDto)
  @ApiOperation({
    operationId: 'recordRecommendationEvents',
    summary: 'Record impressions, clicks, and add-to-cart of recommendations',
  })
  async recordEvents(
    @Param({ schema: tableTokenParamsSchema }) params: { tableToken: string },
    @Body({ schema: recommendationEventsSchema })
    input: RecommendationEventsInput,
  ) {
    const tenant = await this.recommendations.tenantForTable(params.tableToken);
    return this.events.record(tenant.tenantId, input);
  }

  @Get(':tableToken/recommendations')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(RecommendationResponseDto)
  @ApiOperation({
    operationId: 'getPublicRecommendations',
    summary: 'Recommend menu items for the QR menu page or cart',
  })
  async get(
    @Param({ schema: tableTokenParamsSchema }) params: { tableToken: string },
    @Query({ schema: publicRecommendationQuerySchema })
    query: PublicRecommendationQuery,
  ) {
    const tenant = await this.recommendations.tenantForTable(params.tableToken);
    return this.recommendations.recommend(tenant, {
      surface: query.surface,
      cart: query.cart,
      anchor: query.anchor,
      sessionKey: query.session,
    });
  }
}

/** Saran tambahan saat kasir menginput pesanan baru atau tambahan. */
@ApiTags('Cashier Recommendations')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.CASHIER, UserRole.OWNER, UserRole.ADMIN)
@Controller('cashier/recommendations')
export class CashierRecommendationController {
  constructor(private readonly recommendations: RecommendationService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(RecommendationResponseDto)
  @ApiOperation({
    operationId: 'getCashierRecommendations',
    summary: 'Recommend add-ons for the order being entered by the cashier',
  })
  async get(
    @CurrentUser() actor: AuthenticatedUser,
    @Query({ schema: cashierRecommendationQuerySchema })
    query: CashierRecommendationQuery,
  ) {
    const tenant = await this.recommendations.tenantById(actor.tenantId);
    return this.recommendations.recommend(tenant, {
      surface: 'kasir',
      cart: query.cart,
    });
  }
}

function requestId() {
  return requestContext.getStore()?.requestId ?? null;
}
