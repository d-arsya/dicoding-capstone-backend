import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import { UserEntity } from '../auth/entities/user.entity.js';
import { UserRole, UserStatus } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import type { AppEnv } from '../config/env.schema.js';
import {
  RestaurantConfigEntity,
  TenantStatus,
} from '../restaurant/entities/restaurant-config.entity.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { S3StorageClient } from '../integrations/s3/s3-storage.client.js';
import {
  PaymentEntity,
  PaymentProvider,
} from '../orders/entities/payment.entity.js';
import { OrderPaymentStatus } from '../orders/entities/order.entity.js';
import { PlatformAuditLogEntity } from './entities/platform-audit-log.entity.js';
import { TenantPayoutEntity } from './entities/tenant-payout.entity.js';
import type {
  PlatformTenantCreateInput,
  PlatformTenantActivityListInput,
  PlatformTenantListInput,
  PlatformTenantOwnerResetCredentialsInput,
  PlatformTenantOwnerUpdateInput,
  PlatformTenantUpdateInput,
  PlatformTenantPayoutCreateInput,
  PlatformTenantPayoutListQueryInput,
} from './platform.schemas.js';

@Injectable()
export class PlatformService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auth: AuthService,
    private readonly tenancy: TenancyService,
    private readonly config: ConfigService<AppEnv, true>,
    private readonly s3: S3StorageClient,
  ) {}

  async listTenants(input: PlatformTenantListInput) {
    const repository = this.dataSource.getRepository(RestaurantConfigEntity);
    const query = repository.createQueryBuilder('tenant');
    if (input.status) {
      query.andWhere('tenant.status = :status', { status: input.status });
    }
    if (input.city) {
      query.andWhere('tenant.city = :city', { city: input.city });
    }
    if (input.search) {
      query.andWhere(
        `(
          tenant.name ILIKE :search OR tenant.slug ILIKE :search OR
          tenant.hostname ILIKE :search OR tenant.city ILIKE :search OR
          EXISTS (
            SELECT 1 FROM users owner_search
            WHERE owner_search.tenant_id = tenant.id
              AND owner_search.role = :ownerRole
              AND (
                owner_search.display_name ILIKE :search OR
                owner_search.email ILIKE :search
              )
          )
        )`,
        { search: `%${input.search}%`, ownerRole: UserRole.OWNER },
      );
    }
    if (input.sort === 'name') {
      query.orderBy('LOWER(tenant.name)', 'ASC').addOrderBy('tenant.id', 'ASC');
    } else {
      query
        .orderBy('tenant.created_at', 'DESC')
        .addOrderBy('tenant.id', 'DESC');
    }
    const [tenants, total] = await query
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    const owners = await this.ownersByTenantId(
      this.dataSource.manager,
      tenants.map((tenant) => tenant.id),
    );
    return new PaginatedResult(
      tenants.map((tenant) =>
        this.publicTenant(tenant, owners.get(tenant.id) ?? null),
      ),
      { page: input.page, limit: input.limit, total },
    );
  }

  async getTenantSummary() {
    const repository = this.dataSource.getRepository(RestaurantConfigEntity);
    const statusRows = (await repository
      .createQueryBuilder('tenant')
      .select('tenant.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('tenant.status')
      .getRawMany()) as Array<{ status: TenantStatus; count: number | string }>;
    const counts = new Map(
      statusRows.map((row) => [row.status, Number(row.count)]),
    );
    const cityRows = (await repository
      .createQueryBuilder('tenant')
      .select('tenant.city', 'city')
      .distinct(true)
      .orderBy('tenant.city', 'ASC')
      .getRawMany()) as Array<{ city: string }>;
    const active = counts.get(TenantStatus.ACTIVE) ?? 0;
    const pending = counts.get(TenantStatus.PENDING) ?? 0;
    const inactive = counts.get(TenantStatus.INACTIVE) ?? 0;
    return {
      total: active + pending + inactive,
      active,
      pending,
      inactive,
      cities: cityRows.map((row) => row.city),
    };
  }

  async getTenant(id: string) {
    const tenant = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id });
    if (!tenant) this.notFound();
    const owner = await this.findOwner(this.dataSource.manager, id);
    return this.publicTenant(tenant, owner);
  }

  async getTenantActivity(id: string, input: PlatformTenantActivityListInput) {
    await this.assertTenantExists(this.dataSource.manager, id);
    const [activity, total] = await this.dataSource
      .getRepository(PlatformAuditLogEntity)
      .findAndCount({
        where: { targetTenantId: id },
        order: { createdAt: 'DESC', id: 'DESC' },
        skip: (input.page - 1) * input.limit,
        take: input.limit,
      });
    return new PaginatedResult(
      activity.map((item) => ({
        id: item.id,
        operatorEmail: item.operatorEmail,
        action: item.action,
        requestId: item.requestId,
        metadata: item.metadata,
        createdAt: item.createdAt,
      })),
      { page: input.page, limit: input.limit, total },
    );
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
        return this.publicTenant(tenant, owner);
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
    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(RestaurantConfigEntity);
        const tenant = await repository.findOne({
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!tenant) this.notFound();
        const changes = this.changes(tenant, values);
        Object.assign(tenant, values);
        await repository.save(tenant);
        await this.audit(
          manager,
          operatorEmail,
          'tenant.updated',
          tenant.id,
          requestId,
          { fields: Object.keys(values), changes },
        );
        const owner = await this.findOwner(manager, tenant.id);
        return this.publicTenant(tenant, owner);
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'TENANT_ALREADY_EXISTS',
          message: 'Slug atau hostname sudah digunakan',
        });
      }
      throw error;
    }
  }

  async updateTenantOwner(
    operatorEmail: string,
    id: string,
    input: PlatformTenantOwnerUpdateInput,
    requestId: string | null,
  ) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const tenant = await this.lockTenant(manager, id);
        const owner = await this.findOwner(manager, id, true);
        if (!owner) this.ownerNotFound();
        const changes = this.changes(owner, input);
        Object.assign(owner, input);
        await manager.getRepository(UserEntity).save(owner);
        await this.audit(
          manager,
          operatorEmail,
          'tenant.owner_updated',
          tenant.id,
          requestId,
          { ownerUserId: owner.id, fields: Object.keys(input), changes },
        );
        return this.publicTenant(tenant, owner);
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'OWNER_EMAIL_ALREADY_EXISTS',
          message: 'Email Owner sudah digunakan',
        });
      }
      throw error;
    }
  }

  async resetTenantOwnerCredentials(
    operatorEmail: string,
    id: string,
    input: PlatformTenantOwnerResetCredentialsInput,
    requestId: string | null,
  ) {
    const passwordHash = await this.auth.createPasswordHash(input.password);
    const pinHash = await this.auth.createPinHash(input.pin);
    return this.dataSource.transaction(async (manager) => {
      const tenant = await this.lockTenant(manager, id);
      const owner = await this.findOwner(manager, id, true);
      if (!owner) this.ownerNotFound();
      owner.passwordHash = passwordHash;
      owner.pinHash = pinHash;
      owner.mustChangePassword = true;
      await manager.getRepository(UserEntity).save(owner);
      await this.auth.revokeAllSessions(
        manager,
        tenant.id,
        owner.id,
        'platform_credentials_reset',
      );
      await this.audit(
        manager,
        operatorEmail,
        'tenant.owner_credentials_reset',
        tenant.id,
        requestId,
        { ownerUserId: owner.id },
      );
      return this.publicTenant(tenant, owner);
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
      const previousStatus = tenant.status;
      tenant.status = status;
      await repository.save(tenant);
      if (status === TenantStatus.INACTIVE) {
        await this.auth.revokeTenantSessions(
          manager,
          tenant.id,
          'tenant_deactivated',
        );
      }
      await this.audit(
        manager,
        operatorEmail,
        status === TenantStatus.ACTIVE
          ? 'tenant.activated'
          : 'tenant.deactivated',
        tenant.id,
        requestId,
        { from: previousStatus, to: status },
      );
      const owner = await this.findOwner(manager, tenant.id);
      return this.publicTenant(tenant, owner);
    });
  }

  async auditAssistantView(
    operatorEmail: string,
    tenantId: string,
    period: { from: string; to: string },
    requestId: string | null,
  ): Promise<void> {
    await this.audit(
      this.dataSource.manager,
      operatorEmail,
      'platform.assistant_usage.viewed',
      tenantId,
      requestId,
      { from: period.from, to: period.to },
    );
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

  async auditSentimentAction(
    operatorEmail: string,
    action: 'platform.sentiment.view_tenant' | 'platform.sentiment.reload',
    targetTenantId: string | null,
    requestId: string | null,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    await this.audit(
      this.dataSource.manager,
      operatorEmail,
      action,
      targetTenantId,
      requestId,
      metadata,
    );
  }

  private async audit(
    manager: EntityManager,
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
      status: user.status,
      mustChangePassword: user.mustChangePassword,
    };
  }

  private publicTenant(
    tenant: RestaurantConfigEntity,
    owner: UserEntity | null,
  ) {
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
      owner: owner ? this.publicOwner(owner) : null,
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
    };
  }

  private async ownersByTenantId(
    manager: EntityManager,
    tenantIds: string[],
  ): Promise<Map<string, UserEntity>> {
    if (!tenantIds.length) return new Map();
    const owners = await manager.getRepository(UserEntity).find({
      where: { tenantId: In(tenantIds), role: UserRole.OWNER },
    });
    return new Map(owners.map((owner) => [owner.tenantId, owner]));
  }

  private findOwner(
    manager: EntityManager,
    tenantId: string,
    lock = false,
  ): Promise<UserEntity | null> {
    return manager.getRepository(UserEntity).findOne({
      where: { tenantId, role: UserRole.OWNER },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }

  private async lockTenant(
    manager: EntityManager,
    id: string,
  ): Promise<RestaurantConfigEntity> {
    const tenant = await manager.getRepository(RestaurantConfigEntity).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!tenant) this.notFound();
    return tenant;
  }

  private async assertTenantExists(
    manager: EntityManager,
    id: string,
  ): Promise<void> {
    const exists = await manager
      .getRepository(RestaurantConfigEntity)
      .existsBy({ id });
    if (!exists) this.notFound();
  }

  private changes(
    current: object,
    values: Record<string, unknown>,
  ): Record<string, { from: unknown; to: unknown }> {
    return Object.fromEntries(
      Object.entries(values).map(([field, value]) => [
        field,
        {
          from: (current as Record<string, unknown>)[field],
          to: value,
        },
      ]),
    );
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

  private ownerNotFound(): never {
    throw new NotFoundException({
      code: 'TENANT_OWNER_NOT_FOUND',
      message: 'Owner tenant tidak ditemukan',
    });
  }

  async getTenantSettlementSummary(tenantId: string) {
    await this.assertTenantExists(this.dataSource.manager, tenantId);

    const payments = await this.dataSource
      .getRepository(PaymentEntity)
      .createQueryBuilder('p')
      .where('p.tenant_id = :tenantId', { tenantId })
      .andWhere('p.payment_provider = :provider', {
        provider: PaymentProvider.MIDTRANS,
      })
      .andWhere('p.status = :status', { status: OrderPaymentStatus.PAID })
      .getMany();

    let totalGrossSales = 0;
    let totalMdrDeducted = 0;
    let totalProviderMdr = 0;
    let totalCustomerFees = 0;

    for (const p of payments) {
      totalGrossSales += p.amount;
      totalProviderMdr += p.providerMdrAmount;
      totalCustomerFees += p.customerFeeAmount;
      if (p.mdrHandling === 'absorb') {
        totalMdrDeducted += p.providerMdrAmount;
      }
    }

    const totalNetPayable = Math.max(0, totalGrossSales - totalMdrDeducted);

    const payouts = await this.dataSource
      .getRepository(TenantPayoutEntity)
      .find({ where: { tenantId } });

    const totalPaidOut = payouts.reduce((sum, p) => sum + p.totalDeducted, 0);
    const remainingPayableBalance = Math.max(0, totalNetPayable - totalPaidOut);

    return {
      totalGrossSales,
      totalProviderMdr,
      totalCustomerFees,
      totalMdrDeducted,
      totalNetPayable,
      totalPaidOut,
      remainingPayableBalance,
    };
  }

  async recordTenantPayout(
    operatorEmail: string,
    tenantId: string,
    input: PlatformTenantPayoutCreateInput,
    requestId: string | null,
  ) {
    await this.assertTenantExists(this.dataSource.manager, tenantId);
    const totalDeducted = input.transferAmount + input.disbursementFee;

    const payout = this.dataSource.getRepository(TenantPayoutEntity).create({
      id: randomUUID(),
      tenantId,
      transferAmount: input.transferAmount,
      disbursementFee: input.disbursementFee,
      totalDeducted,
      transferDate: input.transferDate,
      proofStorageKey: input.proofStorageKey,
      bankName: input.bankName,
      accountNumber: input.accountNumber,
      accountHolderName: input.accountHolderName,
      referenceNumber: input.referenceNumber || null,
      notes: input.notes || null,
      createdBy: randomUUID(),
    });

    await this.dataSource.getRepository(TenantPayoutEntity).save(payout);

    await this.audit(
      this.dataSource.manager,
      operatorEmail,
      'tenant.payout_recorded',
      tenantId,
      requestId,
      {
        payoutId: payout.id,
        transferAmount: payout.transferAmount,
        disbursementFee: payout.disbursementFee,
        totalDeducted: payout.totalDeducted,
      },
    );

    return this.toPayoutDto(payout);
  }

  async listTenantPayouts(
    tenantId: string,
    input: PlatformTenantPayoutListQueryInput,
  ) {
    await this.assertTenantExists(this.dataSource.manager, tenantId);
    const repository = this.dataSource.getRepository(TenantPayoutEntity);
    const [payouts, total] = await repository.findAndCount({
      where: { tenantId },
      order: { transferDate: 'DESC', createdAt: 'DESC' },
      skip: (input.page - 1) * input.limit,
      take: input.limit,
    });

    const items = await Promise.all(payouts.map((p) => this.toPayoutDto(p)));

    return new PaginatedResult(items, {
      page: input.page,
      limit: input.limit,
      total,
    });
  }

  private async toPayoutDto(payout: TenantPayoutEntity) {
    let proofUrl = '';
    try {
      proofUrl = await this.s3.createDownloadUrl({
        key: payout.proofStorageKey,
        expiresInSeconds: 3600,
      });
    } catch {
      proofUrl = '';
    }

    return {
      id: payout.id,
      tenantId: payout.tenantId,
      transferAmount: payout.transferAmount,
      disbursementFee: payout.disbursementFee,
      totalDeducted: payout.totalDeducted,
      transferDate: payout.transferDate,
      proofUrl,
      bankName: payout.bankName,
      accountNumber: payout.accountNumber,
      accountHolderName: payout.accountHolderName,
      referenceNumber: payout.referenceNumber,
      notes: payout.notes,
      createdAt: payout.createdAt.toISOString(),
    };
  }
}
