import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import { ApiEnvelopeResponse } from '../common/api-response.swagger.js';
import { requestContext } from '../observability/request-context.js';
import { RecommendationSettingsResponseDto } from './recommendation-response.dto.js';
import { RecommendationSettingsService } from './recommendation-settings.service.js';
import {
  categoryRoleSchema,
  menuRecommendationSchema,
  recommendationIdParamsSchema,
  type CategoryRoleInput,
  type MenuRecommendationInput,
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

function requestId() {
  return requestContext.getStore()?.requestId ?? null;
}
