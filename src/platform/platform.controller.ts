import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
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
import { PlatformAuthService } from './platform-auth.service.js';
import { PlatformGuard, type PlatformRequest } from './platform.guard.js';
import {
  platformLoginSchema,
  platformTenantCreateSchema,
  platformTenantIdSchema,
  platformTenantUpdateSchema,
  type PlatformLoginInput,
  type PlatformTenantCreateInput,
  type PlatformTenantUpdateInput,
} from './platform.schemas.js';
import { PlatformService } from './platform.service.js';

@ApiTags('Platform Admin')
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly auth: PlatformAuthService,
    private readonly platform: PlatformService,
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
  listTenants() {
    return this.platform.listTenants();
  }

  @Post('tenants')
  @UseGuards(PlatformGuard)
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

  @Post('tenants/:id/activate')
  @UseGuards(PlatformGuard)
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
