import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { AuthGuard, RolesGuard, SessionGuard } from '../auth/auth.guards.js';
import { UserRole, type AuthenticatedUser } from '../auth/auth.types.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import { ReportingAssistantResponseDto } from './assistant-reporting.dto.js';
import { AssistantReportingService } from './assistant-reporting.service.js';
import {
  ReportingOverviewResponseDto,
  ReportingShiftDto,
} from './reporting-response.dto.js';
import {
  reportingAssistantSchema,
  reportingOverviewSchema,
  reportingShiftListSchema,
  type ReportingAssistantInput,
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
  constructor(
    private readonly reporting: ReportingService,
    private readonly assistant: AssistantReportingService,
  ) {}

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

  @Get('assistant')
  // Admin resto ikut memantau asisten; laporan keuangan lain tetap khusus Owner.
  @Roles(UserRole.OWNER, UserRole.ADMIN)
  @ApiEnvelopeResponse(ReportingAssistantResponseDto)
  @ApiOperation({
    operationId: 'getReportingAssistant',
    summary: 'Get AI ordering assistant usage for the last 30 days at most',
  })
  assistantReport(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: reportingAssistantSchema }) input: ReportingAssistantInput,
  ) {
    return this.assistant.owner(user.tenantId, input);
  }
}
