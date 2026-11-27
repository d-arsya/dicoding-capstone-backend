import { z } from 'zod';
import { TenantStatus } from '../restaurant/entities/restaurant-config.entity.js';

export const platformLoginSchema = z.object({
  email: z.email().transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(128),
});

export const platformTenantCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(80),
  hostname: z.string().trim().toLowerCase().min(1).max(253),
  city: z.string().trim().min(1).max(120),
  timezone: z.string().trim().min(1).max(64).default('Asia/Jakarta'),
  qrBaseUrl: z.url(),
  orderExpiryMinutes: z.number().int().min(5).max(120).default(15),
  ownerEmail: z.email().transform((value) => value.toLowerCase()),
  ownerDisplayName: z.string().trim().min(1).max(120),
  ownerPassword: z.string().min(8).max(128),
  ownerPin: z.string().regex(/^\d{4}$/),
});

export const platformTenantUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(80)
      .optional(),
    hostname: z.string().trim().toLowerCase().min(1).max(253).optional(),
    city: z.string().trim().min(1).max(120).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    qrBaseUrl: z.url().optional(),
    orderExpiryMinutes: z.number().int().min(5).max(120).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

export const platformTenantListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(8),
  search: z.string().trim().max(120).optional(),
  status: z.enum(TenantStatus).optional(),
  city: z.string().trim().min(1).max(120).optional(),
  sort: z.enum(['newest', 'name']).default('newest'),
});

export const platformTenantOwnerUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    email: z
      .email()
      .transform((value) => value.toLowerCase())
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

export const platformTenantOwnerResetCredentialsSchema = z.object({
  password: z.string().min(8).max(128),
  pin: z.string().regex(/^\d{4}$/),
});

export const platformTenantActivityListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const platformTenantPayoutCreateSchema = z.object({
  transferAmount: z.number().int().positive(),
  disbursementFee: z.number().int().min(0).default(0),
  transferDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  proofStorageKey: z.string().trim().min(1).max(255),
  bankName: z.string().trim().min(1).max(50),
  accountNumber: z.string().trim().min(1).max(50),
  accountHolderName: z.string().trim().min(1).max(120),
  referenceNumber: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const platformTenantPayoutListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const platformTenantIdSchema = z.object({ id: z.uuid() });

export type PlatformLoginInput = z.infer<typeof platformLoginSchema>;
export type PlatformTenantCreateInput = z.infer<
  typeof platformTenantCreateSchema
>;
export type PlatformTenantUpdateInput = z.infer<
  typeof platformTenantUpdateSchema
>;
export type PlatformTenantListInput = z.infer<typeof platformTenantListSchema>;
export type PlatformTenantOwnerUpdateInput = z.infer<
  typeof platformTenantOwnerUpdateSchema
>;
export type PlatformTenantOwnerResetCredentialsInput = z.infer<
  typeof platformTenantOwnerResetCredentialsSchema
>;
export type PlatformTenantActivityListInput = z.infer<
  typeof platformTenantActivityListSchema
>;
export type PlatformTenantPayoutCreateInput = z.infer<
  typeof platformTenantPayoutCreateSchema
>;
export type PlatformTenantPayoutListQueryInput = z.infer<
  typeof platformTenantPayoutListQuerySchema
>;
