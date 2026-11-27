import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PaginatedResult } from '../common/api-response.js';
import { maskKey } from '../common/mask-key.js';
import {
  MidtransCredentialMode,
  QrisMode,
  RestaurantConfigEntity,
  TenantStatus,
} from './entities/restaurant-config.entity.js';
import type { AppEnv } from '../config/env.schema.js';
import { TaxRateEntity } from './entities/tax-rate.entity.js';
import { RestaurantInfoEntity } from './entities/restaurant-info.entity.js';
import { TenantPayoutEntity } from '../platform/entities/tenant-payout.entity.js';
import {
  PaymentEntity,
  PaymentProvider,
} from '../orders/entities/payment.entity.js';
import { OrderPaymentStatus } from '../orders/entities/order.entity.js';
import { localToday } from './opening-status.js';
import { S3StorageClient } from '../integrations/s3/s3-storage.client.js';
import type {
  QrisImageConfirmInput,
  QrisImageUploadInput,
  RestaurantConfigPatchInput,
  RestaurantInfoPutInput,
  TaxRateCreateInput,
} from './restaurant.schemas.js';
import { QrisService } from './qris.service.js';

@Injectable()
export class RestaurantService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
    private readonly storage: S3StorageClient,
    private readonly qrisService: QrisService,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  async getConfig(tenantId: string) {
    const config = await this.getConfigEntity(tenantId);
    return this.toConfig(config, await this.getCurrentTaxRate(tenantId));
  }

  async updateConfig(
    actor: AuthenticatedUser,
    input: RestaurantConfigPatchInput,
    requestId: string | null,
  ) {
    const updated = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RestaurantConfigEntity);
      const config = await repository.findOne({
        where: { id: actor.tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!config) throw this.notReady();
      const patchData = { ...input };
      if (patchData.midtransServerKey !== undefined) {
        if (patchData.midtransServerKey && patchData.midtransServerKey.trim()) {
          config.midtransServerKey = patchData.midtransServerKey.trim();
        }
        delete patchData.midtransServerKey;
      }
      Object.assign(config, patchData);
      await repository.save(config);
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'restaurant_config.updated',
        targetType: 'restaurant_config',
        targetId: config.id,
        requestId,
        metadata: { fields: Object.keys(input) },
      });
      return config;
    });
    return this.toConfig(updated, await this.getCurrentTaxRate(actor.tenantId));
  }

  /** Info restoran terstruktur; nilai default "belum diisi" bila belum pernah disimpan. */
  async getInfo(tenantId: string) {
    const info = await this.dataSource
      .getRepository(RestaurantInfoEntity)
      .findOneBy({ tenantId });
    return this.toInfo(info ?? this.emptyInfo(tenantId));
  }

  async putInfo(
    actor: AuthenticatedUser,
    input: RestaurantInfoPutInput,
    requestId: string | null,
  ) {
    const config = await this.getConfigEntity(actor.tenantId);
    // Libur yang sudah lewat menurut tanggal lokal tenant tidak perlu disimpan.
    const today = localToday(new Date(), config.timezone);
    const saved = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RestaurantInfoEntity);
      const info = repository.create({
        ...input,
        closures: input.closures.filter((closure) => closure.date >= today),
        tenantId: actor.tenantId,
        updatedBy: actor.id,
      });
      await repository.save(info);
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'restaurant_info.updated',
        targetType: 'restaurant_info',
        targetId: actor.tenantId,
        requestId,
        metadata: {},
      });
      return info;
    });
    return this.toInfo(saved);
  }

  async createQrisImageUpload(
    actor: AuthenticatedUser,
    input: QrisImageUploadInput,
    requestId: string | null,
  ) {
    await this.getConfigEntity(actor.tenantId);
    const extension =
      input.contentType === 'image/jpeg'
        ? 'jpg'
        : input.contentType.slice('image/'.length);
    const storageKey = `tenants/${actor.tenantId}/restaurant/qris/${randomUUID()}.${extension}`;
    try {
      const uploadUrl = await this.storage.createUploadUrl({
        key: storageKey,
        contentType: input.contentType,
        expiresInSeconds: 300,
      });
      await this.dataSource.transaction(async (manager) => {
        await this.authService.writeAudit(manager, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          action: 'restaurant_config.qris_upload_issued',
          targetType: 'restaurant_config',
          targetId: actor.tenantId,
          requestId,
          metadata: {
            contentType: input.contentType,
            contentLength: input.contentLength,
          },
        });
      });
      return {
        storageKey,
        uploadUrl,
        method: 'PUT',
        headers: { 'Content-Type': input.contentType },
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      };
    } catch (error) {
      if (error instanceof Error && error.message === 'S3_DISABLED') {
        throw this.s3Unavailable();
      }
      throw error;
    }
  }

  async confirmQrisImage(
    actor: AuthenticatedUser,
    input: QrisImageConfirmInput,
    requestId: string | null,
  ) {
    if (
      !new RegExp(
        `^tenants/${actor.tenantId}/restaurant/qris/[a-f0-9-]+\\.(png|jpg|webp)$`,
        'i',
      ).test(input.storageKey)
    ) {
      throw this.qrisImageInvalid();
    }
    let verified;
    try {
      verified = await this.storage.downloadVerifiedImage(input.storageKey, {
        allowedContentTypes: ['image/png', 'image/jpeg', 'image/webp'],
        maxBytes: 5 * 1024 * 1024,
      });
    } catch (error) {
      this.throwQrisStorageError(error);
    }
    let payload: string;
    try {
      payload = await this.qrisService.decodeAndValidate(verified!.body);
    } catch (error) {
      if (error instanceof Error && error.message === 'QRIS_IMAGE_INVALID') {
        throw new UnsupportedMediaTypeException({
          code: 'QRIS_IMAGE_INVALID',
          message: 'Ukuran atau format gambar QRIS tidak valid',
        });
      }
      throw new UnsupportedMediaTypeException({
        code: 'QRIS_PAYLOAD_INVALID',
        message: 'Gambar tidak berisi QRIS statis yang valid',
      });
    }
    const previousKey = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RestaurantConfigEntity);
      const config = await repository.findOne({
        where: { id: actor.tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!config) throw this.notReady();
      const previous = config.qrisStorageKey;
      config.qrisStorageKey = input.storageKey;
      config.qrisPayload = payload;
      await repository.save(config);
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'restaurant_config.qris_confirmed',
        targetType: 'restaurant_config',
        targetId: actor.tenantId,
        requestId,
        metadata: {},
      });
      return previous;
    });
    if (previousKey && previousKey !== input.storageKey) {
      void this.storage.deleteObject(previousKey).catch(() => undefined);
    }
    return this.getConfig(actor.tenantId);
  }

  async removeQrisImage(actor: AuthenticatedUser, requestId: string | null) {
    const previousKey = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RestaurantConfigEntity);
      const config = await repository.findOne({
        where: { id: actor.tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!config) throw this.notReady();
      const previous = config.qrisStorageKey;
      config.qrisStorageKey = null;
      config.qrisPayload = null;
      await repository.save(config);
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        action: 'restaurant_config.qris_removed',
        targetType: 'restaurant_config',
        targetId: actor.tenantId,
        requestId,
        metadata: {},
      });
      return previous;
    });
    if (previousKey)
      void this.storage.deleteObject(previousKey).catch(() => undefined);
    return { removed: Boolean(previousKey) };
  }

  async getQrisInstruction(
    config: RestaurantConfigEntity,
    expiresInSeconds = 900,
  ) {
    if (!config.qrisStorageKey || !config.qrisPayload) return null;
    try {
      return {
        mode: 'manual_proof',
        qrisUrl: await this.storage.createDownloadUrl({
          key: config.qrisStorageKey,
          expiresInSeconds,
        }),
        expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
        payload: config.qrisPayload,
        mdrFee: null,
      };
    } catch {
      return null;
    }
  }

  isQrisEnabled(config: RestaurantConfigEntity): boolean {
    if (config.qrisMode === QrisMode.MANUAL_PROOF) {
      return Boolean(config.qrisStorageKey && config.qrisPayload);
    }
    if (config.midtransCredentialMode === MidtransCredentialMode.CUSTOM) {
      return Boolean(config.midtransServerKey);
    }
    return Boolean(this.config.get('MIDTRANS_SERVER_KEY'));
  }

  async listTaxRates(tenantId: string, page: number, limit: number) {
    const repository = this.dataSource.getRepository(TaxRateEntity);
    const [rates, total] = await repository.findAndCount({
      where: { tenantId },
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
        message: 'Waktu berlaku tarif pajak tidak boleh di masa lalu',
      });
    }

    try {
      const rate = await this.dataSource.transaction(async (manager) => {
        const created = manager.getRepository(TaxRateEntity).create({
          id: randomUUID(),
          tenantId: actor.tenantId,
          rateBps: input.rateBps,
          effectiveFrom,
          cancelledAt: null,
          createdBy: actor.id,
          cancelledBy: null,
        });
        await manager.getRepository(TaxRateEntity).save(created);
        await this.authService.writeAudit(manager, {
          tenantId: actor.tenantId,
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
          message: 'Tarif pajak untuk waktu berlaku ini sudah ada',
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
        where: { tenantId: actor.tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!rate) {
        throw new NotFoundException({
          code: 'TAX_RATE_NOT_FOUND',
          message: 'Tarif pajak tidak ditemukan',
        });
      }
      if (rate.cancelledAt) return rate;
      if (rate.effectiveFrom.getTime() <= Date.now()) {
        throw new ConflictException({
          code: 'TAX_RATE_IMMUTABLE',
          message: 'Tarif pajak yang sudah berlaku tidak dapat dibatalkan',
        });
      }
      rate.cancelledAt = new Date();
      rate.cancelledBy = actor.id;
      await repository.save(rate);
      await this.authService.writeAudit(manager, {
        tenantId: actor.tenantId,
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

  async getCurrentTaxRate(
    tenantId: string,
    at = new Date(),
  ): Promise<TaxRateEntity | null> {
    return this.dataSource
      .getRepository(TaxRateEntity)
      .createQueryBuilder('rate')
      .where('rate.tenant_id = :tenantId', { tenantId })
      .andWhere('rate.effective_from <= :at', { at })
      .andWhere('rate.cancelled_at IS NULL')
      .orderBy('rate.effective_from', 'DESC')
      .addOrderBy('rate.id', 'DESC')
      .getOne();
  }

  async getTenantPayouts(tenantId: string) {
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
      .find({
        where: { tenantId },
        order: { transferDate: 'DESC', createdAt: 'DESC' },
      });

    const totalPaidOut = payouts.reduce((sum, p) => sum + p.totalDeducted, 0);
    const remainingPayableBalance = Math.max(0, totalNetPayable - totalPaidOut);

    const payoutItems = await Promise.all(
      payouts.map(async (payout) => {
        let proofUrl = '';
        try {
          proofUrl = await this.storage.createDownloadUrl({
            key: payout.proofStorageKey,
            expiresInSeconds: 3600,
          });
        } catch {
          proofUrl = '';
        }
        return {
          id: payout.id,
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
      }),
    );

    return {
      summary: {
        totalGrossSales,
        totalProviderMdr,
        totalCustomerFees,
        totalMdrDeducted,
        totalNetPayable,
        totalPaidOut,
        remainingPayableBalance,
      },
      payouts: payoutItems,
    };
  }

  async getConfigEntity(tenantId: string): Promise<RestaurantConfigEntity> {
    const config = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: tenantId });
    if (!config) throw this.notReady();
    if (config.status !== TenantStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'TENANT_INACTIVE',
        message: 'Tenant tidak aktif',
      });
    }
    return config;
  }

  buildOrderingUrl(
    config: Pick<RestaurantConfigEntity, 'qrBaseUrl'>,
    token: string,
  ): string {
    return `${config.qrBaseUrl}/${token}`;
  }

  private async toConfig(
    config: RestaurantConfigEntity,
    rate: TaxRateEntity | null,
  ) {
    return {
      id: config.id,
      name: config.name,
      city: config.city,
      timezone: config.timezone,
      qrBaseUrl: config.qrBaseUrl,
      orderExpiryMinutes: config.orderExpiryMinutes,
      chatbotEnabled: config.chatbotEnabled,
      chatbotKnowledge: config.chatbotKnowledge,
      qrisMode: config.qrisMode,
      midtransCredentialMode: config.midtransCredentialMode,
      midtransServerKeyMasked: maskKey(config.midtransServerKey),
      midtransClientKey: config.midtransClientKey,
      midtransIsProduction: config.midtransIsProduction,
      qrisMdrHandling: config.qrisMdrHandling,
      qris: await this.getQrisInstruction(config),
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

  private emptyInfo(tenantId: string): RestaurantInfoEntity {
    return Object.assign(new RestaurantInfoEntity(), {
      tenantId,
      weeklyHours: {},
      closures: [],
      wifiSsid: null,
      wifiPassword: null,
      wifiPasswordHidden: false,
      reservationAccepted: null,
      reservationContact: null,
      reservationNote: '',
      halalStatus: 'unknown',
      takeawayAvailable: null,
      outsideFoodAllowed: null,
      policyNote: '',
      facilities: [],
      facilityNote: '',
      updatedBy: null,
    });
  }

  private toInfo(info: RestaurantInfoEntity) {
    return {
      weeklyHours: info.weeklyHours,
      closures: info.closures,
      wifiSsid: info.wifiSsid,
      wifiPassword: info.wifiPassword,
      wifiPasswordHidden: info.wifiPasswordHidden,
      reservationAccepted: info.reservationAccepted,
      reservationContact: info.reservationContact,
      reservationNote: info.reservationNote,
      halalStatus: info.halalStatus,
      takeawayAvailable: info.takeawayAvailable,
      outsideFoodAllowed: info.outsideFoodAllowed,
      policyNote: info.policyNote,
      facilities: info.facilities,
      facilityNote: info.facilityNote,
      updatedAt: info.updatedAt?.toISOString() ?? null,
    };
  }

  private notReady(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      code: 'RESTAURANT_NOT_READY',
      message: 'Konfigurasi restoran belum siap',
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

  private s3Unavailable(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      code: 'S3_UNAVAILABLE',
      message: 'Penyimpanan file tidak tersedia',
    });
  }

  private qrisImageInvalid(): UnsupportedMediaTypeException {
    return new UnsupportedMediaTypeException({
      code: 'QRIS_IMAGE_INVALID',
      message: 'Kunci gambar QRIS tidak valid',
    });
  }

  private throwQrisStorageError(error: unknown): never {
    if (error instanceof Error && error.message === 'S3_DISABLED') {
      throw this.s3Unavailable();
    }
    if (error instanceof Error && error.message === 'S3_OBJECT_TOO_LARGE') {
      throw new PayloadTooLargeException({
        code: 'QRIS_IMAGE_TOO_LARGE',
        message: 'Ukuran gambar QRIS melebihi 5 MB',
      });
    }
    if (
      error instanceof Error &&
      [
        'S3_CONTENT_TYPE_INVALID',
        'S3_MAGIC_BYTES_INVALID',
        'S3_OBJECT_BODY_UNAVAILABLE',
      ].includes(error.message)
    ) {
      throw this.qrisImageInvalid();
    }
    throw this.qrisImageInvalid();
  }
}
