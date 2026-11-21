import { describe, expect, it } from 'vitest';
import { ROLES_KEY } from '../src/auth/auth.decorators.js';
import { UserRole } from '../src/auth/auth.types.js';
import { ReportingController } from '../src/reporting/reporting.controller.js';
import { safeReportingInteger } from '../src/reporting/reporting.service.js';
import {
  reportingOverviewSchema,
  reportingShiftListSchema,
} from '../src/reporting/reporting.schemas.js';

describe('reporting schemas', () => {
  it('restricts the reporting controller to Owners', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ReportingController)).toEqual([
      UserRole.OWNER,
    ]);
  });

  it('accepts an omitted or inclusive date range', () => {
    expect(reportingOverviewSchema.parse({})).toEqual({});
    expect(
      reportingOverviewSchema.parse({ from: '2026-11-01', to: '2026-11-30' }),
    ).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('rejects partial, reversed, and overlong ranges', () => {
    expect(() =>
      reportingOverviewSchema.parse({ from: '2026-11-01' }),
    ).toThrow();
    expect(() =>
      reportingOverviewSchema.parse({
        from: '2026-11-30',
        to: '2026-11-01',
      }),
    ).toThrow();
    expect(() =>
      reportingOverviewSchema.parse({
        from: '2025-01-01',
        to: '2026-01-02',
      }),
    ).toThrow();
  });

  it('applies shift pagination defaults and limits', () => {
    expect(reportingShiftListSchema.parse({})).toEqual({
      page: 1,
      limit: 20,
    });
    expect(() => reportingShiftListSchema.parse({ limit: 101 })).toThrow();
  });

  it('rejects reporting totals outside the JSON safe-integer range', () => {
    expect(() => safeReportingInteger('9007199254740992')).toThrow(
      'Reporting value exceeds JSON safe integer range',
    );
  });
});
