import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import { UserEntity } from '../auth/entities/user.entity.js';
import { UserRole, UserStatus } from '../auth/auth.types.js';
import type { AppEnv } from '../config/env.schema.js';
import {
  RestaurantConfigEntity,
  TenantStatus,
} from '../restaurant/entities/restaurant-config.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { PlatformAuditLogEntity } from './entities/platform-audit-log.entity.js';
import type {
  PlatformTenantCreateInput,
  PlatformTenantUpdateInput,
} from './platform.schemas.js';

@Injectable()
export class PlatformService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auth: AuthService,
    private readonly tenancy: TenancyService,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  async listTenants() {
    const tenants = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .find({
        order: { createdAt: 'DESC', id: 'DESC' },
      });
    return tenants.map((tenant) => this.publicTenant(tenant));
  }

  async createTenant(
    operatorEmail: string,
    input: PlatformTenantCreateInput,
    requestId: string | null,
  ) {
    const hostname = this.assertTenantHostname(input.hostname);
    const passwordHash = await this.auth.createPasswordHash(
      input.ownerPassword,
    );
    const pinHash = await this.auth.createPinHash(input.ownerPin);
    try {
      return await this.dataSource.transaction(async (manager) => {
        const tenant = manager.getRepository(RestaurantConfigEntity).create({
          id: randomUUID(),
          name: input.name,
          slug: input.slug,
          hostname,
          status: TenantStatus.PENDING,
          city: input.city,
          timezone: input.timezone,
          qrBaseUrl: input.qrBaseUrl,
          orderExpiryMinutes: input.orderExpiryMinutes,
          qrisStorageKey: null,
          qrisPayload: null,
        });
        await manager.getRepository(RestaurantConfigEntity).save(tenant);
        const owner = manager.getRepository(UserEntity).create({
          id: randomUUID(),
          tenantId: tenant.id,
          email: input.ownerEmail,
          displayName: input.ownerDisplayName,
          role: UserRole.OWNER,
          status: UserStatus.ACTIVE,
          passwordHash,
          pinHash,
          mustChangePassword: true,
        });
        await manager.getRepository(UserEntity).save(owner);
        await this.audit(
          manager,
          operatorEmail,
          'tenant.created',
          tenant.id,
          requestId,
          {
            slug: tenant.slug,
            hostname: tenant.hostname,
            ownerUserId: owner.id,
          },
        );
        return {
          tenant: this.publicTenant(tenant),
          owner: this.publicOwner(owner),
        };
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'TENANT_OR_OWNER_ALREADY_EXISTS',
          message: 'Slug, hostname, atau email Owner sudah digunakan',
        });
      }
      throw error;
    }
  }

  async updateTenant(
    operatorEmail: string,
    id: string,
    input: PlatformTenantUpdateInput,
    requestId: string | null,
  ) {
    const values = {
      ...input,
      ...(input.hostname
        ? { hostname: this.assertTenantHostname(input.hostname) }
        : {}),
    };
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RestaurantConfigEntity);
      const tenant = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tenant) this.notFound();
      Object.assign(tenant, values);
      await repository.save(tenant);
      await this.audit(
        manager,
        operatorEmail,
        'tenant.updated',
        tenant.id,
        requestId,
        {
          fields: Object.keys(values),
        },
      );
      return this.publicTenant(tenant);
    });
  }

  async setStatus(
    operatorEmail: string,
    id: string,
    status: TenantStatus.ACTIVE | TenantStatus.INACTIVE,
    requestId: string | null,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RestaurantConfigEntity);
      const tenant = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tenant) this.notFound();
      tenant.status = status;
      await repository.save(tenant);
      await this.audit(
        manager,
        operatorEmail,
        status === TenantStatus.ACTIVE
          ? 'tenant.activated'
          : 'tenant.deactivated',
        tenant.id,
        requestId,
      );
      return this.publicTenant(tenant);
    });
  }

  async auditSession(
    operatorEmail: string,
    action: 'platform.login' | 'platform.logout',
    requestId: string | null,
  ): Promise<void> {
    await this.audit(
      this.dataSource.manager,
      operatorEmail,
      action,
      null,
      requestId,
    );
  }

  private assertTenantHostname(value: string): string {
    const hostname = this.tenancy.normalizeHostname(value);
    const reserved = new Set([
      ...this.config.get('PUBLIC_HOSTNAMES'),
      ...this.config.get('PLATFORM_HOSTNAMES'),
      'api.tumbass.my.id',
      'api.tumbass.localhost',
    ]);
    const domainPattern =
      /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
    const localPattern =
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+localhost$/;
    if (
      reserved.has(hostname) ||
      (!domainPattern.test(hostname) && !localPattern.test(hostname))
    ) {
      throw new ConflictException({
        code: 'TENANT_HOSTNAME_RESERVED',
        message: 'Hostname tenant tidak valid atau dicadangkan',
      });
    }
    return hostname;
  }

  private async audit(
    manager: DataSource['manager'],
    operatorEmail: string,
    action: string,
    targetTenantId: string | null,
    requestId: string | null,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    await manager.getRepository(PlatformAuditLogEntity).save({
      id: randomUUID(),
      operatorEmail,
      action,
      targetTenantId,
      requestId,
      metadata,
    });
  }

  private publicOwner(user: UserEntity) {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      mustChangePassword: user.mustChangePassword,
    };
  }

  private publicTenant(tenant: RestaurantConfigEntity) {
    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      hostname: tenant.hostname,
      status: tenant.status,
      city: tenant.city,
      timezone: tenant.timezone,
      qrBaseUrl: tenant.qrBaseUrl,
      orderExpiryMinutes: tenant.orderExpiryMinutes,
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
    };
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '23505'
    );
  }

  private notFound(): never {
    throw new NotFoundException({
      code: 'TENANT_NOT_FOUND',
      message: 'Tenant tidak ditemukan',
    });
  }
}
