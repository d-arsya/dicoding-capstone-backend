import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { authError } from '../auth/auth-error.js';
import { AuthService } from '../auth/auth.service.js';
import { PaginatedResult } from '../common/api-response.js';
import {
  UserRole,
  UserStatus,
  type AuthenticatedUser,
} from '../auth/auth.types.js';
import { UserEntity } from '../auth/entities/user.entity.js';
import type {
  PaginationInput,
  ResetPasswordInput,
  ResetPinInput,
  StaffCreateInput,
  StaffUpdateInput,
} from '../auth/auth.schemas.js';

@Injectable()
export class StaffService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
  ) {}

  async list(actor: AuthenticatedUser, pagination: PaginationInput) {
    const roles = this.managedRoles(actor.role);
    if (!roles.length) {
      return new PaginatedResult([], {
        page: pagination.page,
        limit: pagination.limit,
        total: 0,
      });
    }

    const repository = this.dataSource.getRepository(UserEntity);
    const [users, total] = await repository.findAndCount({
      where: { tenantId: actor.tenantId, role: In(roles) },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
    });
    return new PaginatedResult(
      users.map((user) => this.toPublicUser(user)),
      {
        page: pagination.page,
        limit: pagination.limit,
        total,
      },
    );
  }

  async create(
    actor: AuthenticatedUser,
    input: StaffCreateInput,
    requestId: string | null,
  ) {
    this.assertCanManageRole(actor.role, input.role);
    const id = randomUUID();
    const passwordHash = await this.authService.createPasswordHash(
      input.password,
    );
    const pinHash = await this.authService.createPinHash(input.pin);

    try {
      const user = await this.dataSource.transaction(async (manager) => {
        const existing = await manager.getRepository(UserEntity).findOne({
          where: { email: input.email },
        });
        if (existing) {
          throw new ConflictException({
            code: 'EMAIL_ALREADY_EXISTS',
            message: 'Email sudah digunakan',
          });
        }
        const created = manager.getRepository(UserEntity).create({
          id,
          tenantId: actor.tenantId,
          email: input.email,
          displayName: input.displayName,
          role: input.role,
          status: UserStatus.ACTIVE,
          passwordHash,
          pinHash,
          mustChangePassword: false,
        });
        await manager.getRepository(UserEntity).save(created);
        await this.authService.writeAudit(manager, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          action: 'staff.created',
          targetType: 'user',
          targetId: created.id,
          requestId,
          metadata: { role: created.role },
        });
        return created;
      });
      return this.toPublicUser(user);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'Email sudah digunakan',
        });
      }
      throw error;
    }
  }

  async update(
    actor: AuthenticatedUser,
    id: string,
    input: StaffUpdateInput,
    requestId: string | null,
  ) {
    const user = await this.getManagedUser(actor, id);
    if (user.id === actor.id) {
      throw authError(
        403,
        'STAFF_SCOPE_FORBIDDEN',
        'You cannot manage your own account here',
      );
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(UserEntity);
        const locked = await repository.findOne({
          where: { tenantId: actor.tenantId, id: user.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked)
          throw new NotFoundException({
            code: 'STAFF_NOT_FOUND',
            message: 'Staf tidak ditemukan',
          });

        const previous = {
          email: locked.email,
          displayName: locked.displayName,
          status: locked.status,
        };
        if (input.email !== undefined) locked.email = input.email;
        if (input.displayName !== undefined)
          locked.displayName = input.displayName;
        if (input.status !== undefined) locked.status = input.status;

        const emailChanged = locked.email !== previous.email;
        const disabled =
          locked.status === UserStatus.DISABLED &&
          previous.status !== UserStatus.DISABLED;
        if (emailChanged || disabled) {
          await this.authService.revokeAllSessions(
            manager,
            actor.tenantId,
            locked.id,
            disabled ? 'account_disabled' : 'email_changed',
          );
        }

        await repository.save(locked);
        await this.authService.writeAudit(manager, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          action: disabled ? 'staff.disabled' : 'staff.updated',
          targetType: 'user',
          targetId: locked.id,
          requestId,
          metadata: {
            previous,
            current: {
              email: locked.email,
              displayName: locked.displayName,
              status: locked.status,
            },
          },
        });
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'Email sudah digunakan',
        });
      }
      throw error;
    }

    const updated = await this.dataSource
      .getRepository(UserEntity)
      .findOneBy({ tenantId: actor.tenantId, id: user.id });
    if (!updated)
      throw new NotFoundException({
        code: 'STAFF_NOT_FOUND',
        message: 'Staf tidak ditemukan',
      });
    return this.toPublicUser(updated);
  }

  async resetPassword(
    actor: AuthenticatedUser,
    id: string,
    input: ResetPasswordInput,
    requestId: string | null,
  ): Promise<void> {
    const user = await this.getManagedUser(actor, id);
    const passwordHash = await this.authService.createPasswordHash(
      input.password,
    );
    await this.dataSource.transaction(async (manager) => {
      await manager
        .getRepository(UserEntity)
        .update(
          { tenantId: actor.tenantId, id: user.id },
          { passwordHash, mustChangePassword: true },
        );
      await this.authService.revokeAllSessions(
        manager,
        actor.tenantId,
        user.id,
        'password_reset',
      );
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'staff.password_reset',
        targetType: 'user',
        targetId: user.id,
        requestId,
      });
    });
  }

  async resetPin(
    actor: AuthenticatedUser,
    id: string,
    input: ResetPinInput,
    requestId: string | null,
  ): Promise<void> {
    const user = await this.getManagedUser(actor, id);
    const pinHash = await this.authService.createPinHash(input.pin);
    await this.dataSource.transaction(async (manager) => {
      await manager
        .getRepository(UserEntity)
        .update({ tenantId: actor.tenantId, id: user.id }, { pinHash });
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'staff.pin_reset',
        targetType: 'user',
        targetId: user.id,
        requestId,
      });
    });
  }

  private async getManagedUser(
    actor: AuthenticatedUser,
    id: string,
  ): Promise<UserEntity> {
    const user = await this.dataSource
      .getRepository(UserEntity)
      .findOneBy({ tenantId: actor.tenantId, id });
    if (!user)
      throw new NotFoundException({
        code: 'STAFF_NOT_FOUND',
        message: 'Staf tidak ditemukan',
      });
    if (!this.managedRoles(actor.role).includes(user.role)) {
      throw authError(
        403,
        'STAFF_SCOPE_FORBIDDEN',
        'You cannot manage this staff account',
      );
    }
    return user;
  }

  private managedRoles(role: UserRole): UserRole[] {
    if (role === UserRole.OWNER) return [UserRole.ADMIN];
    if (role === UserRole.ADMIN) return [UserRole.CASHIER];
    return [];
  }

  private assertCanManageRole(actorRole: UserRole, targetRole: UserRole): void {
    if (!this.managedRoles(actorRole).includes(targetRole)) {
      throw authError(
        403,
        'STAFF_SCOPE_FORBIDDEN',
        'You cannot manage this staff role',
      );
    }
  }

  private toPublicUser(user: UserEntity) {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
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
