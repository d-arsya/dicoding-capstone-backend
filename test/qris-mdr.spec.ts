import { describe, expect, it } from 'vitest';
import {
  calculateQrisPaymentAmounts,
  parseProviderRupiah,
  QRIS_MDR_RATE_BPS,
} from '../src/orders/qris-mdr.js';

describe('QRIS MDR calculations', () => {
  it('keeps the customer charge unchanged when the merchant absorbs MDR', () => {
    expect(calculateQrisPaymentAmounts(100_000, 'absorb')).toEqual({
      baseAmount: 100_000,
      chargedAmount: 100_000,
      customerFeeAmount: 0,
      providerMdrAmount: 700,
    });
  });

  it('grosses up Rp100.000 to Rp100.705 when the customer pays MDR', () => {
    const result = calculateQrisPaymentAmounts(100_000, 'pass_to_customer');

    expect(QRIS_MDR_RATE_BPS).toBe(70);
    expect(result).toEqual({
      baseAmount: 100_000,
      chargedAmount: 100_705,
      customerFeeAmount: 705,
      providerMdrAmount: 705,
    });
    expect(result.chargedAmount - result.providerMdrAmount).toBe(100_000);
  });

  it.each([1, 100, 9_999, 250_000, 10_000_000])(
    'applies the fixed 0.7%% gross-up formula to a base amount of %i',
    (baseAmount) => {
      const result = calculateQrisPaymentAmounts(
        baseAmount,
        'pass_to_customer',
      );
      expect(result.chargedAmount).toBe(
        Math.ceil((baseAmount * 10_000) / 9_930),
      );
      expect(
        result.chargedAmount - result.providerMdrAmount,
      ).toBeGreaterThanOrEqual(baseAmount);
    },
  );

  it('rejects invalid and unsafe amounts', () => {
    expect(() => calculateQrisPaymentAmounts(-1, 'absorb')).toThrow(RangeError);
    expect(() =>
      calculateQrisPaymentAmounts(Number.MAX_SAFE_INTEGER, 'pass_to_customer'),
    ).toThrow(RangeError);
  });

  it('parses only whole-rupiah provider amounts', () => {
    expect(parseProviderRupiah('100705.00')).toBe(100_705);
    expect(parseProviderRupiah('100705.50')).toBeNull();
    expect(parseProviderRupiah('not-a-number')).toBeNull();
  });
});
