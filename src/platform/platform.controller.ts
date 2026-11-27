import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { requestContext } from '../observability/request-context.js';
import type { TenancyRequest } from '../tenancy/tenancy-request.js';
import { TenantStatus } from '../restaurant/entities/restaurant-config.entity.js';
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from '../common/api-response.swagger.js';
import {
  PlatformAssistantTenantResponseDto,
  PlatformAssistantUsageResponseDto,
} from '../reporting/assistant-reporting.dto.js';
import { AssistantReportingService } from '../reporting/assistant-reporting.service.js';
import {
  reportingAssistantSchema,
  type ReportingAssistantInput,
} from '../reporting/reporting.schemas.js';
import {
  PlatformSentimentOverviewResponseDto,
  PlatformSentimentReloadResponseDto,
  PlatformSentimentTenantDetailResponseDto,
} from '../reviews/platform-sentiment.dto.js';
import {
  platformSentimentQuerySchema,
  PlatformSentimentService,
  type PlatformSentimentQueryInput,
} from '../reviews/platform-sentiment.service.js';
import { PlatformAuthService } from './platform-auth.service.js';
import { PlatformGuard, type PlatformRequest } from './platform.guard.js';
import {
  platformLoginSchema,
  platformTenantActivityListSchema,
  platformTenantCreateSchema,
  platformTenantIdSchema,
  platformTenantListSchema,
  platformTenantOwnerResetCredentialsSchema,
  platformTenantOwnerUpdateSchema,
  platformTenantUpdateSchema,
  platformTenantPayoutCreateSchema,
  platformTenantPayoutListQuerySchema,
  type PlatformLoginInput,
  type PlatformTenantActivityListInput,
  type PlatformTenantCreateInput,
  type PlatformTenantListInput,
  type PlatformTenantOwnerResetCredentialsInput,
  type PlatformTenantOwnerUpdateInput,
  type PlatformTenantUpdateInput,
  type PlatformTenantPayoutCreateInput,
  type PlatformTenantPayoutListQueryInput,
} from './platform.schemas.js';
import { PlatformService } from './platform.service.js';
import {
  PlatformTenantActivityResponseDto,
  PlatformTenantPayoutResponseDto,
  PlatformTenantResponseDto,
  PlatformTenantSettlementSummaryResponseDto,
  PlatformTenantSummaryResponseDto,
} from './platform-response.dto.js';

@ApiTags('Platform Admin')
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly auth: PlatformAuthService,
    private readonly platform: PlatformService,
    private readonly assistant: AssistantReportingService,
    private readonly platformSentiment: PlatformSentimentService,
  ) {}

  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Login as the environment-configured Platform Admin',
  })
  async login(
    @Req() request: TenancyRequest,
    @Body({ schema: platformLoginSchema }) input: PlatformLoginInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertPlatformSurface(request);
    this.assertOrigin(request);
    const result = await this.auth.login(input);
    this.auth.setCookie(response, result.token);
    await this.platform.auditSession(
      result.email,
      'platform.login',
      this.requestId(),
    );
    return { operator: { email: result.email } };
  }

  @Post('logout')
  @UseGuards(PlatformGuard)
  async logout(
    @Req() request: PlatformRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.platform.auditSession(
      this.operator(request),
      'platform.logout',
      this.requestId(),
    );
    this.auth.clearCookie(response);
    return { revoked: true };
  }

  @Get('me')
  @UseGuards(PlatformGuard)
  me(@Req() request: PlatformRequest) {
    return { operator: { email: this.operator(request) } };
  }

  @Get('tenants')
  @UseGuards(PlatformGuard)
  @ApiPaginatedResponse(PlatformTenantResponseDto)
  listTenants(
    @Query({ schema: platformTenantListSchema }) input: PlatformTenantListInput,
  ) {
    return this.platform.listTenants(input);
  }

  @Get('assistant-usage')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformAssistantUsageResponseDto)
  @ApiOperation({
    operationId: 'getPlatformAssistantUsage',
    summary: 'Get AI assistant usage across tenants (UTC days, 30 days max)',
  })
  assistantUsage(
    @Query({ schema: reportingAssistantSchema }) input: ReportingAssistantInput,
  ) {
    return this.assistant.platform(input);
  }

  @Get('assistant-usage/:id')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformAssistantTenantResponseDto)
  @ApiOperation({
    operationId: 'getPlatformAssistantTenant',
    summary: 'Get AI assistant usage for one tenant (audited, aggregates only)',
  })
  async assistantTenant(
    @Req() request: PlatformRequest,
    @Param({ schema: platformTenantIdSchema }) params: { id: string },
    @Query({ schema: reportingAssistantSchema }) input: ReportingAssistantInput,
  ) {
    const report = await this.assistant.platformTenant(params.id, input);
    // Membuka angka satu tenant adalah aksi lintas tenant, jadi dicatat.
    await this.platform.auditAssistantView(
      this.operator(request),
      params.id,
      report.period,
      this.requestId(),
    );
    return report;
  }

  @Get('sentiment')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformSentimentOverviewResponseDto)
  @ApiOperation({
    operationId: 'getPlatformSentimentOverview',
    summary:
      'Get sentiment & AI model health overview across tenants (aggregates only)',
  })
  sentimentOverview(
    @Query({ schema: platformSentimentQuerySchema })
    input: PlatformSentimentQueryInput,
  ) {
    return this.platformSentiment.overview(input);
  }

  @Get('sentiment/:id')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformSentimentTenantDetailResponseDto)
  @ApiOperation({
    operationId: 'getPlatformSentimentTenant',
    summary:
      'Get sentiment aggregates for one tenant (audited, no comment text)',
  })
  async sentimentTenant(
    @Req() request: PlatformRequest,
    @Param({ schema: platformTenantIdSchema }) params: { id: string },
    @Query({ schema: platformSentimentQuerySchema })
    input: PlatformSentimentQueryInput,
  ) {
    const report = await this.platformSentiment.tenantDetail(params.id, input);
    await this.platform.auditSentimentAction(
      this.operator(request),
      'platform.sentiment.view_tenant',
      params.id,
      this.requestId(),
      { days: report.days },
    );
    return report;
  }

  @Post('sentiment/reload')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformSentimentReloadResponseDto, { status: 201 })
  @ApiOperation({
    operationId: 'reloadPlatformSentimentModel',
    summary: 'Trigger sentiment model hot-reload from S3 (audited)',
  })
  async reloadSentimentModel(@Req() request: PlatformRequest) {
    const result = await this.platformSentiment.reloadModel();
    await this.platform.auditSentimentAction(
      this.operator(request),
      'platform.sentiment.reload',
      null,
      this.requestId(),
      { modelVersion: result.modelVersion, source: result.source },
    );
    return result;
  }

  @Get('tenants/summary')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformTenantSummaryResponseDto)
  tenantSummary() {
    return this.platform.getTenantSummary();
  }

  @Get('tenants/:id')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformTenantResponseDto)
  getTenant(@Param({ schema: platformTenantIdSchema }) params: { id: string }) {
    return this.platform.getTenant(params.id);
  }

  @Get('tenants/:id/activity')
  @UseGuards(PlatformGuard)
  @ApiPaginatedResponse(PlatformTenantActivityResponseDto)
  getTenantActivity(
    @Param({ schema: platformTenantIdSchema }) params: { id: string },
    @Query({ schema: platformTenantActivityListSchema })
    input: PlatformTenantActivityListInput,
  ) {
    return this.platform.getTenantActivity(params.id, input);
  }

  @Post('tenants')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformTenantResponseDto, { status: 201 })
  createTenant(
    @Req() request: PlatformRequest,
    @Body({ schema: platformTenantCreateSchema })
    input: PlatformTenantCreateInput,
  ) {
    return this.platform.createTenant(
      this.operator(request),
      input,
      this.requestId(),
    );
  }

  @Patch('tenants/:id')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformTenantResponseDto)
  updateTenant(
    @Req() request: PlatformRequest,
    @Param({ schema: platformTenantIdSchema }) params: { id: string },
    @Body({ schema: platformTenantUpdateSchema })
    input: PlatformTenantUpdateInput,
  ) {
    return this.platform.updateTenant(
      this.operator(request),
      params.id,
      input,
      this.requestId(),
    );
  }

  @Patch('tenants/:id/owner')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformTenantResponseDto)
  updateTenantOwner(
    @Req() request: PlatformRequest,
    @Param({ schema: platformTenantIdSchema }) params: { id: string },
    @Body({ schema: platformTenantOwnerUpdateSchema })
    input: PlatformTenantOwnerUpdateInput,
  ) {
    return this.platform.updateTenantOwner(
      this.operator(request),
      params.id,
      input,
      this.requestId(),
    );
  }

  @Post('tenants/:id/owner/reset-credentials')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformTenantResponseDto, { status: 201 })
  resetTenantOwnerCredentials(
    @Req() request: PlatformRequest,
    @Param({ schema: platformTenantIdSchema }) params: { id: string },
    @Body({ schema: platformTenantOwnerResetCredentialsSchema })
    input: PlatformTenantOwnerResetCredentialsInput,
  ) {
    return this.platform.resetTenantOwnerCredentials(
      this.operator(request),
      params.id,
      input,
      this.requestId(),
    );
  }

  @Post('tenants/:id/activate')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformTenantResponseDto, { status: 201 })
  activate(
    @Req() request: PlatformRequest,
    @Param({ schema: platformTenantIdSchema }) params: { id: string },
  ) {
    return this.platform.setStatus(
      this.operator(request),
      params.id,
      TenantStatus.ACTIVE,
      this.requestId(),
    );
  }

  @Post('tenants/:id/deactivate')
  @UseGuards(PlatformGuard)
  @ApiEnvelopeResponse(PlatformTenantResponseDto, { status: 201 })
  deactivate(
    @Req() request: PlatformRequest,
    @Param({ schema: platformTenantIdSchema }) params: { id: string },
  ) {
    return this.platform.setStatus(
      this.operator(request),
      params.id,
      TenantStatus.INACTIVE,
      this.requestId(),
    );
  }

  private assertPlatformSurface(request: TenancyRequest): void {
    if (request.surfaceContext?.surface !== 'platform') {
      throw new ForbiddenException({
        code: 'PLATFORM_HOST_REQUIRED',
        message: 'Login Platform Admin hanya tersedia pada hostname platform',
      });
    }
  }

  @Get('tenants/:id/settlements')
  @UseGuards(PlatformGuard)
  @ApiOperation({
    summary: 'Ringkasan saldo payable & settlement Midtrans platform',
  })
  @ApiEnvelopeResponse(PlatformTenantSettlementSummaryResponseDto)
  async getTenantSettlements(@Param('id') id: string) {
    const valid = platformTenantIdSchema.parse({ id });
    return this.platform.getTenantSettlementSummary(valid.id);
  }

  @Post('tenants/:id/payouts')
  @UseGuards(PlatformGuard)
  @ApiOperation({
    summary: 'Mencatat payout manual dan bukti transfer ke tenant',
  })
  @ApiEnvelopeResponse(PlatformTenantPayoutResponseDto)
  async recordPayout(
    @Param('id') id: string,
    @Body() body: PlatformTenantPayoutCreateInput,
    @Req() req: PlatformRequest,
  ) {
    const validId = platformTenantIdSchema.parse({ id });
    const validInput = platformTenantPayoutCreateSchema.parse(body);
    return this.platform.recordTenantPayout(
      this.operator(req),
      validId.id,
      validInput,
      this.requestId(),
    );
  }

  @Get('tenants/:id/payouts')
  @UseGuards(PlatformGuard)
  @ApiOperation({ summary: 'Riwayat payout manual tenant' })
  @ApiPaginatedResponse(PlatformTenantPayoutResponseDto)
  async listPayouts(
    @Param('id') id: string,
    @Query() query: PlatformTenantPayoutListQueryInput,
  ) {
    const validId = platformTenantIdSchema.parse({ id });
    const validQuery = platformTenantPayoutListQuerySchema.parse(query);
    return this.platform.listTenantPayouts(validId.id, validQuery);
  }

  private assertOrigin(request: TenancyRequest): void {
    const origin = request.get('origin');
    const hostname = request.surfaceContext?.hostname;
    try {
      if (!origin || !hostname || new URL(origin).hostname !== hostname)
        throw new Error('invalid origin');
    } catch {
      throw new ForbiddenException({
        code: 'ORIGIN_INVALID',
        message: 'Origin request tidak valid',
      });
    }
  }

  private operator(request: PlatformRequest): string {
    if (!request.platformOperatorEmail)
      throw new Error('Missing platform operator');
    return request.platformOperatorEmail;
  }

  private requestId(): string | null {
    return requestContext.getStore()?.requestId ?? null;
  }
}
