import { describe, expect, it } from 'vitest';
import { validateQrisPayload } from '../src/restaurant/qris.service.js';

describe('QRIS payload validation', () => {
  it('rejects dynamic QR payloads', () => {
    const payload = '000201010212';
    expect(() => validateQrisPayload(payload)).toThrow('QRIS_PAYLOAD_INVALID');
  });

  it('rejects payloads with a bad CRC', () => {
    const payload =
      '00020101021126300014ID.CO.QRIS.WWW0116TESTMERCHANT6304FFFF';
    expect(() => validateQrisPayload(payload)).toThrow('QRIS_PAYLOAD_INVALID');
  });
});
