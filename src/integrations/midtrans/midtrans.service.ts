import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { requestContext } from '../../observability/request-context.js';
import { OrderEntity } from '../../orders/entities/order.entity.js';
import {
  PaymentEntity,
  PaymentProvider,
} from '../../orders/entities/payment.entity.js';
import { PaymentService } from '../../orders/payment.service.js';
import { parseProviderRupiah } from '../../orders/qris-mdr.js';
import {
  MidtransCredentialMode,
  RestaurantConfigEntity,
} from '../../restaurant/entities/restaurant-config.entity.js';
import { MidtransClient } from './midtrans.client.js';
import type {
  MidtransChargeQrisParams,
  MidtransChargeResponse,
  MidtransCredentialOverride,
  MidtransCredentials,
} from './midtrans.types.js';
import type { MidtransNotificationPayload } from './midtrans.schemas.js';

@Injectable()
export class MidtransService {
  private readonly logger = new Logger(MidtransService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly client: MidtransClient,
    @Inject(forwardRef(() => PaymentService))
    private readonly paymentService: PaymentService,
  ) {}

  resolveCredentials(
    override?: MidtransCredentialOverride | null,
  ): MidtransCredentials {
    return this.client.resolveCredentials(override);
  }

  async chargeQris(
    credentials: MidtransCredentials,
    params: MidtransChargeQrisParams,
  ): Promise<MidtransChargeResponse> {
    return this.client.chargeQris(credentials, params);
  }

  async handleWebhook(payload: MidtransNotificationPayload) {
    const requestId = requestContext.getStore()?.requestId ?? null;
    this.logger.log(
      `Received Midtrans webhook: order_id=${payload.order_id}, status=${payload.transaction_status}, code=${payload.status_code}`,
    );

    if (!payload.order_id || !payload.transaction_id) {
      this.logger.warn('Midtrans webhook missing order_id or transaction_id');
      return { success: false, message: 'Invalid payload' };
    }

    const order = await this.dataSource.getRepository(OrderEntity).findOne({
      where: { id: payload.order_id },
    });

    if (!order) {
      this.logger.warn(
        `Midtrans webhook order not found: order_id=${payload.order_id}`,
      );
      // Return 200 so Midtrans stops retrying non-existent orders
      return { success: false, message: 'Order not found' };
    }

    const payment = await this.dataSource
      .getRepository(PaymentEntity)
      .findOne({ where: { tenantId: order.tenantId, orderId: order.id } });
    if (!payment || payment.paymentProvider !== PaymentProvider.MIDTRANS) {
      throw new BadRequestException({
        code: 'MIDTRANS_PAYMENT_MISMATCH',
        message: 'Pembayaran Midtrans tidak cocok dengan pesanan',
      });
    }

    const tenantConfig = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOne({ where: { id: order.tenantId } });

    if (!tenantConfig) {
      this.logger.warn(
        `Midtrans webhook tenant config not found for tenant=${order.tenantId}`,
      );
      return { success: false, message: 'Tenant not found' };
    }

    const credentials = this.client.resolveCredentials(
      tenantConfig.midtransCredentialMode === MidtransCredentialMode.CUSTOM
        ? {
            serverKey: tenantConfig.midtransServerKey || undefined,
            clientKey: tenantConfig.midtransClientKey || undefined,
            isProduction: tenantConfig.midtransIsProduction,
          }
        : null,
    );

    // ──────────────────────────────────────────────────────────────
    // Verify webhook authenticity via Midtrans GET Status API.
    // This is the official Midtrans-recommended approach used by all
    // their SDKs (PHP, Node.js, Python): call the status endpoint to
    // get the authoritative transaction state directly from Midtrans,
    // rather than relying solely on local signature_key verification.
    // ──────────────────────────────────────────────────────────────
    let trustedStatus: Awaited<
      ReturnType<typeof this.client.getTransactionStatus>
    >;
    try {
      trustedStatus = await this.client.getTransactionStatus(
        credentials,
        payload.order_id,
      );
    } catch (error) {
      this.logger.error(
        `Failed to verify Midtrans webhook via GET Status API for order=${payload.order_id}`,
        error instanceof Error ? error.message : error,
      );
      // If the status API call fails, fall back to signature verification
      const isValidSignature = this.client.verifySignature(
        payload.signature_key,
        {
          orderId: payload.order_id,
          statusCode: payload.status_code,
          grossAmount: payload.gross_amount,
        },
        credentials.serverKey,
      );

      if (!isValidSignature) {
        this.logger.warn(
          `Invalid Midtrans webhook signature for order_id=${payload.order_id} (GET Status API also failed)`,
        );
        throw new BadRequestException({
          code: 'INVALID_SIGNATURE',
          message: 'Verifikasi webhook Midtrans gagal',
        });
      }
      // Signature valid, use the payload values
      trustedStatus = {
        statusCode: payload.status_code,
        statusMessage: '',
        transactionId: payload.transaction_id,
        orderId: payload.order_id,
        grossAmount: payload.gross_amount,
        currency: 'IDR',
        paymentType: payload.payment_type ?? 'qris',
        transactionTime: '',
        transactionStatus: payload.transaction_status,
        fraudStatus: payload.fraud_status,
        settlementTime: payload.settlement_time,
      };
    }

    // Verify order_id match between payload and trusted response
    if (trustedStatus.orderId !== payload.order_id) {
      this.logger.warn(
        `Midtrans order_id mismatch: payload=${payload.order_id}, status_api=${trustedStatus.orderId}`,
      );
      throw new BadRequestException({
        code: 'ORDER_ID_MISMATCH',
        message: 'Order ID mismatch',
      });
    }

    const trustedAmount = parseProviderRupiah(trustedStatus.grossAmount);
    if (
      trustedStatus.paymentType !== 'qris' ||
      trustedAmount !== payment.chargedAmount ||
      (payment.providerTransactionId !== null &&
        payment.providerTransactionId !== trustedStatus.transactionId)
    ) {
      this.logger.warn(
        `Midtrans payment mismatch for order_id=${payload.order_id}`,
      );
      throw new BadRequestException({
        code: 'MIDTRANS_PAYMENT_MISMATCH',
        message: 'Nominal atau identitas pembayaran Midtrans tidak cocok',
      });
    }

    const txStatus = trustedStatus.transactionStatus;
    let mappedStatus: 'settlement' | 'capture' | 'expire' | null = null;

    if (txStatus === 'settlement' || txStatus === 'capture') {
      mappedStatus = txStatus;
    } else if (txStatus === 'expire') {
      mappedStatus = 'expire';
    }

    if (!mappedStatus) {
      this.logger.log(
        `Midtrans webhook status '${txStatus}' acknowledged without state change for order=${order.id}`,
      );
      return { success: true, message: `Status ${txStatus} acknowledged` };
    }

    const result = await this.paymentService.settleMidtransWebhook(
      order.id,
      trustedStatus.transactionId,
      mappedStatus,
      trustedAmount,
      requestId,
    );

    this.logger.log(
      `Midtrans webhook processed for order ${order.id}: ${JSON.stringify(result)}`,
    );

    return {
      success: true,
      message: 'Notification processed',
      data: result,
    };
  }
}
