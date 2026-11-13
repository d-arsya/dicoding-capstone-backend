import { z } from 'zod';
import { UserRole, UserStatus } from './auth.types.js';

export const loginSchema = z.object({
  email: z.email().transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(128),
});

export const staffCreateSchema = z.object({
  email: z.email().transform((value) => value.toLowerCase()),
  displayName: z.string().trim().min(1).max(120),
  role: z.enum([UserRole.ADMIN, UserRole.CASHIER]),
  password: z.string().min(8).max(128),
  pin: z.string().regex(/^\d{4}$/, 'PIN must contain exactly 4 digits'),
});

export const staffUpdateSchema = z
  .object({
    email: z
      .email()
      .transform((value) => value.toLowerCase())
      .optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
    status: z.enum([UserStatus.ACTIVE, UserStatus.DISABLED]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

export const resetPasswordSchema = z.object({
  password: z.string().min(8).max(128),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(8).max(128),
    newPassword: z.string().min(8).max(128),
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    path: ['newPassword'],
    message: 'New password must be different',
  });

export const resetPinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN must contain exactly 4 digits'),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const staffIdParamsSchema = z.object({
  id: z.uuid(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type StaffCreateInput = z.infer<typeof staffCreateSchema>;
export type StaffUpdateInput = z.infer<typeof staffUpdateSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ResetPinInput = z.infer<typeof resetPinSchema>;
export type PaginationInput = z.infer<typeof paginationSchema>;
