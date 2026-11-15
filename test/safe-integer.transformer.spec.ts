import { describe, expect, it } from 'vitest';
import { safeIntegerTransformer } from '../src/common/safe-integer.transformer.js';

describe('safeIntegerTransformer', () => {
  it('preserves null for nullable bigint columns', () => {
    expect(safeIntegerTransformer.to(null)).toBeNull();
    expect(safeIntegerTransformer.from(null)).toBeNull();
  });

  it('rejects unsafe numbers', () => {
    expect(() =>
      safeIntegerTransformer.to(Number.MAX_SAFE_INTEGER + 1),
    ).toThrow('Value must be a safe integer');
  });
});
