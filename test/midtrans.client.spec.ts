import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { MidtransClient } from '../src/integrations/midtrans/midtrans.client.js';

describe('MidtransClient', () => {
  const createConfigMock = (values: Record<string, unknown> = {}) =>
    ({
      get: (key: string) => values[key],
    }) as never;

  describe('resolveCredentials', () => {
    it('uses environment variables when no override is provided', () => {
      const client = new MidtransClient(
        createConfigMock({
          MIDTRANS_SERVER_KEY: 'SB-Mid-server-default',
          MIDTRANS_CLIENT_KEY: 'SB-Mid-client-default',
          MIDTRANS_IS_PRODUCTION: false,
        }),
      );

      const creds = client.resolveCredentials();
      expect(creds.serverKey).toBe('SB-Mid-server-default');
      expect(creds.clientKey).toBe('SB-Mid-client-default');
      expect(creds.isProduction).toBe(false);
    });

    it('uses tenant overrides when provided', () => {
      const client = new MidtransClient(
        createConfigMock({
          MIDTRANS_SERVER_KEY: 'SB-Mid-server-default',
          MIDTRANS_CLIENT_KEY: 'SB-Mid-client-default',
          MIDTRANS_IS_PRODUCTION: false,
        }),
      );

      const creds = client.resolveCredentials({
        serverKey: 'custom-server-key',
        clientKey: 'custom-client-key',
        isProduction: true,
      });
      expect(creds.serverKey).toBe('custom-server-key');
      expect(creds.clientKey).toBe('custom-client-key');
      expect(creds.isProduction).toBe(true);
    });

    it('throws error when no server key is configured', () => {
      const client = new MidtransClient(createConfigMock({}));
      expect(() => client.resolveCredentials()).toThrow(
        'MIDTRANS_SERVER_KEY_NOT_CONFIGURED',
      );
    });
  });

  describe('verifySignature', () => {
    const orderId = 'order-12345';
    const statusCode = '200';
    const grossAmount = '50000.00';
    const serverKey = 'my-secret-server-key';

    const expectedSignature = createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
      .digest('hex');

    it('returns true for matching signature', () => {
      const client = new MidtransClient(createConfigMock());
      const result = client.verifySignature(
        expectedSignature,
        { orderId, statusCode, grossAmount },
        serverKey,
      );
      expect(result).toBe(true);
    });

    it('returns false for mismatched signature', () => {
      const client = new MidtransClient(createConfigMock());
      const result = client.verifySignature(
        'invalid_signature',
        { orderId, statusCode, grossAmount },
        serverKey,
      );
      expect(result).toBe(false);
    });

    it('allows bypass-dev signature in sandbox/development', () => {
      const client = new MidtransClient(
        createConfigMock({
          NODE_ENV: 'development',
          MIDTRANS_IS_PRODUCTION: false,
        }),
      );
      const result = client.verifySignature(
        'bypass-dev',
        { orderId, statusCode, grossAmount },
        serverKey,
      );
      expect(result).toBe(true);
    });

    it('rejects bypass-dev signature in production mode', () => {
      const client = new MidtransClient(
        createConfigMock({
          NODE_ENV: 'production',
          MIDTRANS_IS_PRODUCTION: true,
        }),
      );
      const result = client.verifySignature(
        'bypass-dev',
        { orderId, statusCode, grossAmount },
        serverKey,
      );
      expect(result).toBe(false);
    });
  });

  describe('chargeQris', () => {
    it('sends correct request payload with custom_field1 from PAYMENT_CUSTOM_FIELD_URL and auth headers', async () => {
      const client = new MidtransClient(
        createConfigMock({
          PAYMENT_CUSTOM_FIELD_URL:
            'https://gateway.example.com/api/v1/webhooks/midtrans',
        }),
      );
      const mockResponseData = {
        status_code: '201',
        status_message: 'Success, QRIS transaction is created',
        transaction_id: 'tx-midtrans-999',
        order_id: 'order-123',
        gross_amount: '50000.00',
        currency: 'IDR',
        payment_type: 'qris',
        transaction_time: '2026-11-27 10:00:00',
        transaction_status: 'pending',
        actions: [
          {
            name: 'generate-qr-code',
            method: 'GET',
            url: 'https://api.sandbox.midtrans.com/v2/qris/tx-midtrans-999/qr-code',
          },
        ],
        qr_string: '00020101021226...midtrans...5802ID',
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify(mockResponseData),
        json: async () => mockResponseData,
      } as never);

      const res = await client.chargeQris(
        {
          serverKey: 'test-server-key',
          isProduction: false,
        },
        {
          orderId: 'order-123',
          grossAmount: 50000,
          customer: {
            firstName: 'John Doe',
          },
        },
      );

      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.sandbox.midtrans.com/v2/charge',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Basic ${Buffer.from('test-server-key:').toString('base64')}`,
          }),
          body: expect.stringContaining(
            '"custom_field1":"https://gateway.example.com/api/v1/webhooks/midtrans"',
          ),
        }),
      );
      const firstCall = fetchSpy.mock.calls[0];
      expect(firstCall).toBeDefined();
      const calledBody = JSON.parse(
        (firstCall![1] as RequestInit).body as string,
      );
      expect(calledBody.custom_field2).toBeUndefined();

      expect(res.transactionId).toBe('tx-midtrans-999');
      expect(res.qrString).toContain('00020101021226');
      expect(res.actions?.[0]?.url).toContain(
        'https://api.sandbox.midtrans.com',
      );

      fetchSpy.mockRestore();
    });
  });

  describe('getTransactionStatus', () => {
    it('calls GET /v2/{orderId}/status with correct auth and returns parsed response', async () => {
      const client = new MidtransClient(createConfigMock({}));
      const mockStatus = {
        status_code: '200',
        status_message: 'Success, transaction is found',
        transaction_id: 'tx-abc-123',
        order_id: 'order-456',
        gross_amount: '50000.00',
        currency: 'IDR',
        payment_type: 'qris',
        transaction_time: '2026-11-27 10:00:00',
        transaction_status: 'settlement',
        fraud_status: 'accept',
        settlement_time: '2026-11-27 10:01:00',
        signature_key: 'some-sig-key-hex',
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify(mockStatus),
      } as never);

      const res = await client.getTransactionStatus(
        { serverKey: 'test-server-key', isProduction: false },
        'order-456',
      );

      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.sandbox.midtrans.com/v2/order-456/status',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({
            Accept: 'application/json',
            Authorization: `Basic ${Buffer.from('test-server-key:').toString('base64')}`,
          }),
        }),
      );

      expect(res.transactionId).toBe('tx-abc-123');
      expect(res.orderId).toBe('order-456');
      expect(res.transactionStatus).toBe('settlement');
      expect(res.grossAmount).toBe('50000.00');
      expect(res.settlementTime).toBe('2026-11-27 10:01:00');

      fetchSpy.mockRestore();
    });

    it('uses production URL when isProduction is true', async () => {
      const client = new MidtransClient(createConfigMock({}));
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            status_code: '200',
            transaction_status: 'settlement',
          }),
      } as never);

      await client.getTransactionStatus(
        { serverKey: 'prod-key', isProduction: true },
        'order-789',
      );

      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.midtrans.com/v2/order-789/status',
        expect.anything(),
      );

      fetchSpy.mockRestore();
    });

    it('throws on non-ok response', async () => {
      const client = new MidtransClient(createConfigMock({}));
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () =>
          JSON.stringify({
            status_code: '404',
            status_message: "Transaction doesn't exist.",
          }),
      } as never);

      await expect(
        client.getTransactionStatus(
          { serverKey: 'test-key', isProduction: false },
          'nonexistent',
        ),
      ).rejects.toThrow('MIDTRANS_STATUS_FAILED_404');

      fetchSpy.mockRestore();
    });
  });
});
