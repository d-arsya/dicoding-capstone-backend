import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { RestaurantConfigEntity } from './entities/restaurant-config.entity.js';
import { TaxRateEntity } from './entities/tax-rate.entity.js';
import type {
  RestaurantConfigPatchInput,
  TaxRateCreateInput,
} from './restaurant.schemas.js';

const CONFIG_ID = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

@Injectable()
export class RestaurantService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
  ) {}

  async getConfig() {
    const config = await this.getConfigEntity();
    return this.toConfig(config, await this.getCurrentTaxRate());
  }

  async updateConfig(
    actor: AuthenticatedUser,
    input: RestaurantConfigPatchInput,
    requestId: string | null,
  ) {
    const updated = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RestaurantConfigEntity);
      const config = await repository.findOne({
        where: { id: CONFIG_ID },
        lock: { mode: 'pessimistic_write' },
      });
      if (!config) throw this.notReady();
      Object.assign(config, input);
      await repository.save(config);
      await this.authService.writeAudit(manager, {
        actorUserId: actor.id,
        action: 'restaurant_config.updated',
        targetType: 'restaurant_config',
        targetId: config.id,
        requestId,
        metadata: { fields: Object.keys(input) },
      });
      return config;
    });
    return this.toConfig(updated, await this.getCurrentTaxRate());
  }

  async listTaxRates(page: number, limit: number) {
    const repository = this.dataSource.getRepository(TaxRateEntity);
    const [rates, total] = await repository.findAndCount({
      order: { effectiveFrom: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return new PaginatedResult(
      rates.map((rate) => this.toTaxRate(rate)),
      { page, limit, total },
    );
  }

  async createTaxRate(
    actor: AuthenticatedUser,
    input: TaxRateCreateInput,
    requestId: string | null,
  ) {
    const now = new Date();
    const effectiveFrom = input.effectiveFrom
      ? new Date(input.effectiveFrom)
      : now;
    if (effectiveFrom.getTime() < now.getTime()) {
      throw new ConflictException({
        code: 'TAX_RATE_EFFECTIVE_IN_PAST',
        message: 'Tax rate effective time cannot be in the past',
      });
    }

    try {
      const rate = await this.dataSource.transaction(async (manager) => {
        const created = manager.getRepository(TaxRateEntity).create({
          id: randomUUID(),
          rateBps: input.rateBps,
          effectiveFrom,
          cancelledAt: null,
          createdBy: actor.id,
          cancelledBy: null,
        });
        await manager.getRepository(TaxRateEntity).save(created);
        await this.authService.writeAudit(manager, {
          actorUserId: actor.id,
          action: 'tax_rate.created',
          targetType: 'tax_rate',
          targetId: created.id,
          requestId,
          metadata: {
            rateBps: created.rateBps,
            effectiveFrom: created.effectiveFrom.toISOString(),
          },
        });
        return created;
      });
      return this.toTaxRate(rate);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'TAX_RATE_EFFECTIVE_CONFLICT',
          message: 'A tax rate already exists for this effective time',
        });
      }
      throw error;
    }
  }

  async cancelTaxRate(
    actor: AuthenticatedUser,
    id: string,
    requestId: string | null,
  ) {
    const result = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(TaxRateEntity);
      const rate = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!rate) {
        throw new NotFoundException({
          code: 'TAX_RATE_NOT_FOUND',
          message: 'Tax rate not found',
        });
      }
      if (rate.cancelledAt) return rate;
      if (rate.effectiveFrom.getTime() <= Date.now()) {
        throw new ConflictException({
          code: 'TAX_RATE_IMMUTABLE',
          message: 'An effective tax rate cannot be cancelled',
        });
      }
      rate.cancelledAt = new Date();
      rate.cancelledBy = actor.id;
      await repository.save(rate);
      await this.authService.writeAudit(manager, {
        actorUserId: actor.id,
        action: 'tax_rate.cancelled',
        targetType: 'tax_rate',
        targetId: rate.id,
        requestId,
        metadata: { effectiveFrom: rate.effectiveFrom.toISOString() },
      });
      return rate;
    });
    return this.toTaxRate(result);
  }

  async getCurrentTaxRate(at = new Date()): Promise<TaxRateEntity | null> {
    return this.dataSource
      .getRepository(TaxRateEntity)
      .createQueryBuilder('rate')
      .where('rate.effective_from <= :at', { at })
      .andWhere('rate.cancelled_at IS NULL')
      .orderBy('rate.effective_from', 'DESC')
      .addOrderBy('rate.id', 'DESC')
      .getOne();
  }

  async getConfigEntity(): Promise<RestaurantConfigEntity> {
    const config = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: CONFIG_ID });
    if (!config) throw this.notReady();
    return config;
  }

  buildOrderingUrl(
    config: Pick<RestaurantConfigEntity, 'qrBaseUrl'>,
    token: string,
  ): string {
    return `${config.qrBaseUrl}/${token}`;
  }

  private toConfig(config: RestaurantConfigEntity, rate: TaxRateEntity | null) {
    return {
      id: config.id,
      name: config.name,
      city: config.city,
      timezone: config.timezone,
      qrBaseUrl: config.qrBaseUrl,
      activeTaxRate: rate ? this.toTaxRate(rate) : null,
      createdAt: config.createdAt.toISOString(),
      updatedAt: config.updatedAt.toISOString(),
    };
  }

  toTaxRate(rate: TaxRateEntity) {
    return {
      id: rate.id,
      rateBps: rate.rateBps,
      effectiveFrom: rate.effectiveFrom.toISOString(),
      cancelledAt: rate.cancelledAt?.toISOString() ?? null,
    };
  }

  private notReady(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      code: 'RESTAURANT_NOT_READY',
      message: 'Restaurant configuration is not ready',
    });
  }

  private isUniqueViolation(error: unknown): boolean {
    return Boolean(
      error &&
      typeof error === 'object' &&
      'driverError' in error &&
      (error.driverError as { code?: string }).code === '23505',
    );
  }
}
