import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AppEnv } from '../config/env.schema.js';
import {
  RestaurantConfigEntity,
  TenantStatus,
} from '../restaurant/entities/restaurant-config.entity.js';
import type { SurfaceContext } from './tenancy.types.js';

@Injectable()
export class TenancyService {
  constructor(
    @InjectRepository(RestaurantConfigEntity)
    private readonly tenants: Repository<RestaurantConfigEntity>,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  normalizeHostname(value: string): string {
    return value.trim().toLowerCase().replace(/\.$/, '').split(':')[0] ?? '';
  }

  async resolveHostname(hostnameValue: string): Promise<SurfaceContext> {
    const hostname = this.normalizeHostname(hostnameValue);
    if (!hostname) {
      throw new NotFoundException({
        code: 'UNKNOWN_FRONTEND_HOST',
        message: 'Hostname frontend tidak dikenal',
      });
    }

    if (this.config.get('PUBLIC_HOSTNAMES').includes(hostname)) {
      return { surface: 'public', hostname, tenant: null };
    }
    if (this.config.get('PLATFORM_HOSTNAMES').includes(hostname)) {
      return { surface: 'platform', hostname, tenant: null };
    }

    const localTenantHostname = this.normalizeHostname(
      this.config.get('LOCAL_DEV_TENANT_HOSTNAME'),
    );
    const isLocalTenant =
      this.config.get('NODE_ENV') === 'development' &&
      hostname === localTenantHostname;
    const tenant = isLocalTenant
      ? await this.tenants
          .createQueryBuilder('tenant')
          .where("LOWER(SPLIT_PART(tenant.hostname, ':', 1)) = :hostname", {
            hostname,
          })
          .orWhere('tenant.slug = :slug', { slug: hostname.split('.')[0] })
          .getOne()
      : await this.tenants.findOne({ where: { hostname } });
    if (!tenant) {
      throw new NotFoundException({
        code: 'UNKNOWN_FRONTEND_HOST',
        message: 'Hostname frontend tidak dikenal',
      });
    }
    if (tenant.status !== TenantStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'TENANT_INACTIVE',
        message: 'Tenant belum aktif atau sedang dinonaktifkan',
      });
    }
    return { surface: 'tenant', hostname, tenant };
  }
}
