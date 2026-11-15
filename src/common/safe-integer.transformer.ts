import type { ValueTransformer } from 'typeorm';

export const safeIntegerTransformer: ValueTransformer = {
  to(value: number | null): number | null {
    if (value === null) return null;
    if (!Number.isSafeInteger(value)) {
      throw new RangeError('Value must be a safe integer');
    }
    return value;
  },
  from(value: string | number | null): number | null {
    if (value === null) return null;
    const numberValue = Number(value);
    if (!Number.isSafeInteger(numberValue)) {
      throw new RangeError('Database value exceeds JavaScript safe integer');
    }
    return numberValue;
  },
};
