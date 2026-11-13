import { z } from 'zod';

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

export const platformTenantIdSchema = z.object({ id: z.uuid() });

export type PlatformLoginInput = z.infer<typeof platformLoginSchema>;
export type PlatformTenantCreateInput = z.infer<
  typeof platformTenantCreateSchema
>;
export type PlatformTenantUpdateInput = z.infer<
  typeof platformTenantUpdateSchema
>;
