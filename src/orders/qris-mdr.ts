import { roundHalfUp } from './order-calculation.js';

export const QRIS_MDR_RATE_BPS = 70;

export type QrisMdrHandlingValue = 'absorb' | 'pass_to_customer';

export interface QrisPaymentAmounts {
  baseAmount: number;
  chargedAmount: number;
  customerFeeAmount: number;
  providerMdrAmount: number;
}

export function calculateQrisPaymentAmounts(
  baseAmount: number,
  handling: QrisMdrHandlingValue,
): QrisPaymentAmounts {
  if (!Number.isSafeInteger(baseAmount) || baseAmount < 0) {
    throw new RangeError(
      'QRIS base amount must be a non-negative safe integer',
    );
  }

  const base = BigInt(baseAmount);
  const rate = BigInt(QRIS_MDR_RATE_BPS);
  const charged =
    handling === 'pass_to_customer'
      ? divideRoundUp(base * 10_000n, 10_000n - rate)
      : base;
  const providerMdr = roundHalfUp(charged, rate);

  return {
    baseAmount,
    chargedAmount: toSafeInteger(charged),
    customerFeeAmount: toSafeInteger(charged - base),
    providerMdrAmount: toSafeInteger(providerMdr),
  };
}

export function parseProviderRupiah(value: string): number | null {
  if (!/^\d+(?:\.0+)?$/.test(value)) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) ? amount : null;
}

function divideRoundUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function toSafeInteger(value: bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new RangeError('QRIS amount exceeds the safe integer range');
  }
  return number;
}
