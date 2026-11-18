import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import {
  ReportingOverviewResponseDto,
  ReportingShiftDto,
} from './reporting-response.dto.js';
import {
  reportingOverviewSchema,
  reportingShiftListSchema,
  type ReportingOverviewInput,
  type ReportingShiftListInput,
} from './reporting.schemas.js';
import { ReportingService } from './reporting.service.js';

@ApiTags('Owner Reporting')
@ApiCookieAuth('access_token')
@UseGuards(AuthGuard, SessionGuard, RolesGuard)
@Roles(UserRole.OWNER)
@Controller('reports')
export class ReportingController {
  constructor(private readonly reporting: ReportingService) {}

  @Get('overview')
  @ApiEnvelopeResponse(ReportingOverviewResponseDto)
  @ApiOperation({
    operationId: 'getReportingOverview',
    summary: 'Get tenant Owner reporting overview',
  })
  overview(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: reportingOverviewSchema }) input: ReportingOverviewInput,
  ) {
    return this.reporting.overview(user.tenantId, input);
  }

  @Get('shifts')
  @ApiPaginatedResponse(ReportingShiftDto)
  @ApiOperation({
    operationId: 'listReportingShifts',
    summary: 'List closed tenant cashier shifts',
  })
  shifts(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: reportingShiftListSchema }) input: ReportingShiftListInput,
  ) {
    return this.reporting.shifts(user.tenantId, input);
  }
}
