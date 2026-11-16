import { Controller, Get, Header, Param, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import { ApiEnvelopeResponse } from '../common/api-response.swagger.js';
import { CatalogService } from './catalog.service.js';
import { PublicCatalogResponseDto } from './catalog-response.dto.js';

@ApiTags('Public Catalog')
@Controller('public/tables')
export class PublicCatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get(':tableToken/catalog')
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(PublicCatalogResponseDto)
  @ApiOperation({
    operationId: 'getPublicCatalog',
    summary: 'Get the public restaurant catalog',
  })
  getCatalog(@Param('tableToken') tableToken: string) {
    return this.catalogService.getPublicCatalog(tableToken);
  }
}

@ApiTags('Cashier Catalog')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.CASHIER)
@Controller('cashier/catalog')
export class CashierCatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiEnvelopeResponse(PublicCatalogResponseDto)
  @ApiOperation({
    operationId: 'getCashierCatalog',
    summary: 'Get active menu and payment instructions for cashier orders',
  })
  get(@CurrentUser() actor: AuthenticatedUser) {
    return this.catalogService.getCashierCatalog(actor.tenantId);
  }
}
