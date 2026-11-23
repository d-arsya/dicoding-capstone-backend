import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { RolesGuard } from '../src/auth/auth.guards.js';
import { UserRole } from '../src/auth/auth.types.js';
import { ReportingController } from '../src/reporting/reporting.controller.js';

function allows(handler: keyof ReportingController, role: UserRole) {
  const context = {
    getHandler: () => ReportingController.prototype[handler],
    getClass: () => ReportingController,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  };
  try {
    return new RolesGuard(new Reflector()).canActivate(context as never);
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}

describe('reporting roles', () => {
  it('opens the assistant report to Owner and Admin only', () => {
    expect(allows('assistantReport', UserRole.OWNER)).toBe(true);
    expect(allows('assistantReport', UserRole.ADMIN)).toBe(true);
    expect(allows('assistantReport', UserRole.CASHIER)).toBe(false);
  });

  it('keeps the financial reports for Owner only', () => {
    expect(allows('overview', UserRole.OWNER)).toBe(true);
    expect(allows('overview', UserRole.ADMIN)).toBe(false);
    expect(allows('shifts', UserRole.ADMIN)).toBe(false);
  });
});
