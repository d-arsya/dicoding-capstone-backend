import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { RestaurantTableEntity } from './entities/restaurant-table.entity.js';
import type {
  TableCreateInput,
  TableListInput,
  TableUpdateInput,
} from './tables.schemas.js';

@Injectable()
export class TablesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
    private readonly restaurantService: RestaurantService,
  ) {}

  async list(actor: AuthenticatedUser, input: TableListInput) {
    const query = this.dataSource
      .getRepository(RestaurantTableEntity)
      .createQueryBuilder('table')
      .where('table.tenant_id = :tenantId', { tenantId: actor.tenantId });
    if (input.search)
      query.andWhere('(table.code ILIKE :search OR table.name ILIKE :search)', {
        search: `%${input.search}%`,
      });
    if (input.isActive !== undefined)
      query.andWhere('table.is_active = :isActive', {
        isActive: input.isActive,
      });
    const [tables, total] = await query
      .orderBy('table.sort_order', 'ASC')
      .addOrderBy('table.code', 'ASC')
      .addOrderBy('table.id', 'ASC')
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getManyAndCount();
    const config = await this.restaurantService.getConfigEntity(actor.tenantId);
    return new PaginatedResult(
      tables.map((table) => this.toTable(table, config.qrBaseUrl)),
      { page: input.page, limit: input.limit, total },
    );
  }

  async create(
    actor: AuthenticatedUser,
    input: TableCreateInput,
    requestId: string | null,
  ) {
    await this.restaurantService.getConfigEntity(actor.tenantId);
    try {
      const table = await this.dataSource.transaction(async (manager) => {
        const created = manager.getRepository(RestaurantTableEntity).create({
          id: randomUUID(),
          tenantId: actor.tenantId,
          ...input,
          qrToken: this.newToken(),
        });
        await manager.getRepository(RestaurantTableEntity).save(created);
        await this.authService.writeAudit(manager, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          action: 'restaurant_table.created',
          targetType: 'restaurant_table',
          targetId: created.id,
          requestId,
          metadata: { code: created.code },
        });
        return created;
      });
      const config = await this.restaurantService.getConfigEntity(
        actor.tenantId,
      );
      return this.toTable(table, config.qrBaseUrl);
    } catch (error) {
      this.throwUnique(error);
      throw error;
    }
  }

  async update(
    actor: AuthenticatedUser,
    id: string,
    input: TableUpdateInput,
    requestId: string | null,
  ) {
    try {
      const table = await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(RestaurantTableEntity);
        const locked = await repository.findOne({
          where: { tenantId: actor.tenantId, id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked) throw this.notFound();
        Object.assign(locked, input);
        await repository.save(locked);
        await this.authService.writeAudit(manager, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          action: 'restaurant_table.updated',
          targetType: 'restaurant_table',
          targetId: id,
          requestId,
          metadata: { fields: Object.keys(input) },
        });
        return locked;
      });
      const config = await this.restaurantService.getConfigEntity(
        actor.tenantId,
      );
      return this.toTable(table, config.qrBaseUrl);
    } catch (error) {
      this.throwUnique(error);
      throw error;
    }
  }

  async rotateToken(
    actor: AuthenticatedUser,
    id: string,
    requestId: string | null,
  ) {
    const table = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RestaurantTableEntity);
      const locked = await repository.findOne({
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw this.notFound();
      locked.qrToken = this.newToken();
      await repository.save(locked);
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'restaurant_table.qr_rotated',
        targetType: 'restaurant_table',
        targetId: id,
        requestId,
        metadata: {},
      });
      return locked;
    });
    const config = await this.restaurantService.getConfigEntity(actor.tenantId);
    return this.toTable(table, config.qrBaseUrl);
  }

  async resolvePublicToken(token: string) {
    const table = await this.dataSource
      .getRepository(RestaurantTableEntity)
      .findOne({ where: { qrToken: token, isActive: true } });
    if (!table) throw this.notFound();
    const config = await this.restaurantService.getConfigEntity(table.tenantId);
    return {
      code: table.code,
      name: table.name,
      restaurantName: config.name,
      city: config.city,
      timezone: config.timezone,
    };
  }

  private toTable(table: RestaurantTableEntity, qrBaseUrl: string) {
    return {
      id: table.id,
      code: table.code,
      name: table.name,
      orderingUrl: this.restaurantService.buildOrderingUrl(
        { qrBaseUrl },
        table.qrToken,
      ),
      sortOrder: table.sortOrder,
      isActive: table.isActive,
    };
  }

  private newToken() {
    return randomBytes(32).toString('base64url');
  }
  private notFound() {
    return new NotFoundException({
      code: 'TABLE_NOT_FOUND',
      message: 'Meja tidak ditemukan',
    });
  }
  private throwUnique(error: unknown): void {
    if (
      error &&
      typeof error === 'object' &&
      'driverError' in error &&
      (error.driverError as { code?: string }).code === '23505'
    )
      throw new ConflictException({
        code: 'TABLE_CODE_EXISTS',
        message: 'Kode meja sudah digunakan',
      });
  }
}
