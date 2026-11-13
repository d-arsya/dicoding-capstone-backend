import { Controller, Get, NotFoundException, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { TenancyRequest } from './tenancy-request.js';

@ApiTags('Public Host Context')
@Controller('public/host-context')
export class HostContextController {
  @Get()
  @ApiOperation({ summary: 'Resolve the trusted frontend hostname context' })
  get(@Req() request: TenancyRequest) {
    const context = request.surfaceContext;
    if (!context) {
      throw new NotFoundException({
        code: 'UNKNOWN_FRONTEND_HOST',
        message: 'Hostname frontend tidak dikenal',
      });
    }
    return {
      surface: context.surface,
      hostname: context.hostname,
      tenant: context.tenant
        ? {
            id: context.tenant.id,
            name: context.tenant.name,
            slug: context.tenant.slug,
            city: context.tenant.city,
            timezone: context.tenant.timezone,
          }
        : null,
    };
  }
}
