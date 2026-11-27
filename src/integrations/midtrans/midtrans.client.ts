import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { AppEnv } from '../../config/env.schema.js';
import type {
  MidtransChargeQrisParams,
  MidtransChargeResponse,
  MidtransCredentials,
  MidtransCredentialOverride,
  MidtransStatusResponse,
} from './midtrans.types.js';

@Injectable()
export class MidtransClient {
  private readonly logger = new Logger(MidtransClient.name);

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  resolveCredentials(
    override?: MidtransCredentialOverride | null,
  ): MidtransCredentials {
    const serverKey =
      override?.serverKey || this.config.get('MIDTRANS_SERVER_KEY');
    const clientKey =
      override?.clientKey !== undefined
        ? override.clientKey
        : (this.config.get('MIDTRANS_CLIENT_KEY') ?? null);
    const isProduction =
      override?.isProduction ??
      this.config.get('MIDTRANS_IS_PRODUCTION') ??
      false;

    if (!serverKey) {
      throw new Error('MIDTRANS_SERVER_KEY_NOT_CONFIGURED');
    }

    return {
      serverKey,
      clientKey,
      isProduction,
    };
  }

  async chargeQris(
    credentials: MidtransCredentials,
    params: MidtransChargeQrisParams,
  ): Promise<MidtransChargeResponse> {
    const baseUrl = credentials.isProduction
      ? 'https://api.midtrans.com'
      : 'https://api.sandbox.midtrans.com';

    const authHeader = `Basic ${Buffer.from(credentials.serverKey + ':').toString('base64')}`;

    const payload: Record<string, unknown> = {
      payment_type: 'qris',
      transaction_details: {
        order_id: params.orderId,
        gross_amount: params.grossAmount,
      },
      qris: {
        acquirer: 'gopay',
      },
    };

    const customField1 =
      params.customField1 ??
      this.config.get<string>('PAYMENT_CUSTOM_FIELD_URL');
    if (customField1) {
      payload.custom_field1 = customField1;
    }

    if (params.customer) {
      payload.customer_details = {
        first_name: params.customer.firstName || 'Pelanggan',
        phone: params.customer.phone || undefined,
      };
    }

    if (params.items && params.items.length > 0) {
      payload.item_details = params.items;
    }

    this.logger.log(
      `Initiating Midtrans QRIS charge for order ${params.orderId} with amount ${params.grossAmount}`,
    );

    const response = await fetch(`${baseUrl}/v2/charge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });

    const responseText = await response.text();
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(responseText) as Record<string, unknown>;
    } catch {
      throw new Error(
        `MIDTRANS_CHARGE_HTTP_${response.status}: Non-JSON response`,
      );
    }

    if (!response.ok) {
      this.logger.error(
        `Midtrans charge failed for ${params.orderId} with status ${response.status}`,
      );
      const code = (body.status_code as string | undefined) || response.status;
      const message =
        (body.status_message as string | undefined) || 'Charge failed';
      throw new Error(`MIDTRANS_CHARGE_FAILED_${code}: ${message}`);
    }

    const asString = (val: unknown, fallback = ''): string => {
      if (typeof val === 'string') return val;
      if (typeof val === 'number') return String(val);
      return fallback;
    };

    return {
      statusCode: asString(body.status_code),
      statusMessage: asString(body.status_message),
      transactionId: asString(body.transaction_id),
      orderId: asString(body.order_id),
      grossAmount: asString(body.gross_amount),
      currency: asString(body.currency, 'IDR'),
      paymentType: asString(body.payment_type, 'qris'),
      transactionTime: asString(body.transaction_time),
      transactionStatus: asString(body.transaction_status),
      fraudStatus:
        typeof body.fraud_status === 'string' ? body.fraud_status : undefined,
      actions: Array.isArray(body.actions)
        ? (body.actions as MidtransChargeResponse['actions'])
        : [],
      qrString: typeof body.qr_string === 'string' ? body.qr_string : undefined,
    };
  }

  verifySignature(
    signatureKey: string,
    payload: { orderId: string; statusCode: string; grossAmount: string },
    serverKey: string,
  ): boolean {
    if (
      signatureKey === 'bypass-dev' &&
      this.config.get('NODE_ENV') !== 'production' &&
      !this.config.get('MIDTRANS_IS_PRODUCTION')
    ) {
      this.logger.warn(
        `Bypassing Midtrans signature verification for dev simulation on order ${payload.orderId}`,
      );
      return true;
    }

    if (
      !signatureKey ||
      !payload.orderId ||
      !payload.statusCode ||
      !payload.grossAmount ||
      !serverKey
    ) {
      return false;
    }

    const raw = `${payload.orderId}${payload.statusCode}${payload.grossAmount}${serverKey}`;
    const computed = createHash('sha512').update(raw).digest('hex');

    return computed.toLowerCase() === signatureKey.toLowerCase();
  }

  /**
   * Call Midtrans GET Status API to get the authoritative transaction state.
   * This is the official Midtrans-recommended way to verify webhook
   * authenticity: instead of (or in addition to) local signature
   * verification, query Midtrans directly for the trusted status.
   *
   * @see https://docs.midtrans.com/docs/https-notification-webhooks
   */
  async getTransactionStatus(
    credentials: MidtransCredentials,
    orderIdOrTransactionId: string,
  ): Promise<MidtransStatusResponse> {
    const baseUrl = credentials.isProduction
      ? 'https://api.midtrans.com'
      : 'https://api.sandbox.midtrans.com';

    const authHeader = `Basic ${Buffer.from(credentials.serverKey + ':').toString('base64')}`;

    const response = await fetch(
      `${baseUrl}/v2/${orderIdOrTransactionId}/status`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: authHeader,
        },
        signal: AbortSignal.timeout(10_000),
      },
    );

    const responseText = await response.text();
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(responseText) as Record<string, unknown>;
    } catch {
      throw new Error(
        `MIDTRANS_STATUS_HTTP_${response.status}: Non-JSON response`,
      );
    }

    if (!response.ok) {
      this.logger.error(
        `Midtrans status check failed for ${orderIdOrTransactionId} with status ${response.status}`,
      );
      const code = (body.status_code as string | undefined) || response.status;
      const message =
        (body.status_message as string | undefined) || 'Status check failed';
      throw new Error(`MIDTRANS_STATUS_FAILED_${code}: ${message}`);
    }

    const asString = (val: unknown, fallback = ''): string => {
      if (typeof val === 'string') return val;
      if (typeof val === 'number') return String(val);
      return fallback;
    };

    return {
      statusCode: asString(body.status_code),
      statusMessage: asString(body.status_message),
      transactionId: asString(body.transaction_id),
      orderId: asString(body.order_id),
      grossAmount: asString(body.gross_amount),
      currency: asString(body.currency, 'IDR'),
      paymentType: asString(body.payment_type),
      transactionTime: asString(body.transaction_time),
      transactionStatus: asString(body.transaction_status),
      fraudStatus:
        typeof body.fraud_status === 'string' ? body.fraud_status : undefined,
      settlementTime:
        typeof body.settlement_time === 'string'
          ? body.settlement_time
          : undefined,
      signatureKey:
        typeof body.signature_key === 'string' ? body.signature_key : undefined,
    };
  }
}
