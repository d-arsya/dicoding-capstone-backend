import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { CentrifugoClient } from './centrifugo/centrifugo.client.js';
import {
  IntegrationOutboxEntity,
  IntegrationOutboxStatus,
} from './integration-outbox.entity.js';

const LEASE_MS = 60_000;
const MAX_ATTEMPTS = 10;

export interface OutboxHandler {
  handle(row: IntegrationOutboxEntity): Promise<void>;
  onDeadLetter?(row: IntegrationOutboxEntity, errorCode: string): Promise<void>;
}

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);
  private readonly handlers = new Map<string, OutboxHandler>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly centrifugo: CentrifugoClient,
  ) {}

  registerHandler(destinationChannel: string, handler: OutboxHandler): void {
    this.handlers.set(destinationChannel, handler);
  }

  async enqueueEvent(
    manager: EntityManager,
    input: {
      tenantId: string;
      destinationChannel: string;
      eventType: string;
      aggregateType: string;
      aggregateId: string;
      payload: Record<string, unknown>;
    },
  ): Promise<void> {
    const repository = manager.getRepository(IntegrationOutboxEntity);
    await repository.save(
      repository.create({
        id: randomUUID(),
        tenantId: input.tenantId,
        destinationChannel: input.destinationChannel,
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        payload: input.payload,
        status: IntegrationOutboxStatus.PENDING,
        attempts: 0,
        nextAttemptAt: new Date(),
        lockedUntil: null,
        lastErrorCode: null,
        deliveredAt: null,
      }),
    );
  }

  async enqueueOrderEvent(
    manager: EntityManager,
    input: {
      tenantId: string;
      orderId: string;
      eventType: string;
      updatedAt: Date;
    },
  ): Promise<void> {
    const payload = {
      eventId: randomUUID(),
      type: input.eventType,
      orderId: input.orderId,
      updatedAt: input.updatedAt.toISOString(),
    };
    const repository = manager.getRepository(IntegrationOutboxEntity);
    await repository.save([
      repository.create({
        id: randomUUID(),
        tenantId: input.tenantId,
        destinationChannel: `$tenant:${input.tenantId}:staff:orders`,
        eventType: input.eventType,
        aggregateType: 'order',
        aggregateId: input.orderId,
        payload,
        status: IntegrationOutboxStatus.PENDING,
        attempts: 0,
        nextAttemptAt: new Date(),
        lockedUntil: null,
        lastErrorCode: null,
        deliveredAt: null,
      }),
      repository.create({
        id: randomUUID(),
        tenantId: input.tenantId,
        destinationChannel: `$tenant:${input.tenantId}:order:${input.orderId}`,
        eventType: input.eventType,
        aggregateType: 'order',
        aggregateId: input.orderId,
        payload,
        status: IntegrationOutboxStatus.PENDING,
        attempts: 0,
        nextAttemptAt: new Date(),
        lockedUntil: null,
        lastErrorCode: null,
        deliveredAt: null,
      }),
    ]);
  }

  @Interval(1_000)
  async dispatch(): Promise<void> {
    try {
      const rows = await this.claimBatch();
      for (const row of rows) await this.dispatchOne(row);
    } catch (error) {
      this.logger.warn(
        {
          errorCode:
            error instanceof Error ? error.name : 'OUTBOX_SCHEMA_UNAVAILABLE',
        },
        'Realtime outbox sweep failed',
      );
    }
  }

  private async claimBatch(): Promise<IntegrationOutboxEntity[]> {
    return this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const rows = await manager
        .getRepository(IntegrationOutboxEntity)
        .createQueryBuilder('outbox')
        .where(
          '(outbox.status = :pending AND outbox.next_attempt_at <= :now) OR (outbox.status = :processing AND outbox.locked_until <= :now)',
          {
            pending: IntegrationOutboxStatus.PENDING,
            processing: IntegrationOutboxStatus.PROCESSING,
            now,
          },
        )
        .orderBy('outbox.created_at', 'ASC')
        .addOrderBy('outbox.id', 'ASC')
        .take(50)
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getMany();
      for (const row of rows) {
        row.status = IntegrationOutboxStatus.PROCESSING;
        row.lockedUntil = new Date(now.getTime() + LEASE_MS);
        row.attempts += 1;
      }
      if (rows.length)
        await manager.getRepository(IntegrationOutboxEntity).save(rows);
      return rows;
    });
  }

  private async dispatchOne(row: IntegrationOutboxEntity): Promise<void> {
    const handler = this.handlers.get(row.destinationChannel);
    try {
      if (handler) {
        await handler.handle(row);
      } else {
        await this.centrifugo.publish({
          channel: row.destinationChannel,
          data: row.payload,
        });
      }
      await this.dataSource.getRepository(IntegrationOutboxEntity).update(
        { tenantId: row.tenantId, id: row.id },
        {
          status: IntegrationOutboxStatus.DELIVERED,
          lockedUntil: null,
          deliveredAt: new Date(),
          lastErrorCode: null,
        },
      );
    } catch (error) {
      const terminal = row.attempts >= MAX_ATTEMPTS;
      const delay = Math.min(
        300_000,
        5_000 * 2 ** Math.max(0, row.attempts - 1),
      );
      const errorCode =
        error instanceof Error
          ? error.message.slice(0, 120)
          : 'OUTBOX_DELIVERY_FAILED';
      await this.dataSource.getRepository(IntegrationOutboxEntity).update(
        { tenantId: row.tenantId, id: row.id },
        {
          status: terminal
            ? IntegrationOutboxStatus.DEAD_LETTER
            : IntegrationOutboxStatus.PENDING,
          lockedUntil: null,
          nextAttemptAt: new Date(Date.now() + delay),
          lastErrorCode: errorCode,
        },
      );
      if (terminal && handler?.onDeadLetter) {
        try {
          await handler.onDeadLetter(row, errorCode);
        } catch (deadLetterError) {
          this.logger.warn(
            {
              eventId: row.id,
              errorCode:
                deadLetterError instanceof Error
                  ? deadLetterError.name
                  : 'DEAD_LETTER_CALLBACK_FAILED',
            },
            'Outbox dead-letter callback failed',
          );
        }
      }
      this.logger.warn(
        { eventId: row.id, attempts: row.attempts, errorCode },
        'Outbox delivery failed',
      );
    }
  }

  @Interval(86_400_000)
  async cleanupDelivered(): Promise<void> {
    try {
      await this.dataSource
        .getRepository(IntegrationOutboxEntity)
        .createQueryBuilder()
        .delete()
        .where('status = :status AND delivered_at < :cutoff', {
          status: IntegrationOutboxStatus.DELIVERED,
          cutoff: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
        })
        .execute();
    } catch (error) {
      this.logger.warn(
        {
          errorCode:
            error instanceof Error ? error.name : 'OUTBOX_SCHEMA_UNAVAILABLE',
        },
        'Realtime outbox cleanup failed',
      );
    }
  }
}
