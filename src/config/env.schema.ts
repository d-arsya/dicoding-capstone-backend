import { z } from 'zod';

const corsOriginSchema = z.url().refine((value) => {
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
}, 'CORS origin must be an http(s) origin without a path');

const hostnameListSchema = z
  .string()
  .min(1)
  .transform((value) =>
    value
      .split(',')
      .map((hostname) => hostname.trim().toLowerCase())
      .filter(Boolean),
  )
  .pipe(z.array(z.string().min(1)).min(1));

const databaseUrlSchema = z
  .url()
  .refine(
    (value) =>
      value.startsWith('postgres://') || value.startsWith('postgresql://'),
    'DATABASE_URL must use the postgres or postgresql protocol',
  );

// PEM dari environment sering ditulis satu baris dengan `\n` literal.
const pemSchema = (label: 'PRIVATE KEY' | 'PUBLIC KEY') =>
  z
    .string()
    .transform((value) => value.replace(/\\n/g, '\n').trim())
    .refine(
      (value) =>
        value.startsWith(`-----BEGIN ${label}-----`) &&
        value.endsWith(`-----END ${label}-----`),
      `Must be a PEM encoded ${label.toLowerCase()}`,
    );

export const databaseEnvSchema = z.object({
  DATABASE_URL: databaseUrlSchema,
});

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4050),
    THROTTLE_LIMIT: z.coerce.number().int().min(1).max(100_000).default(100),
    THROTTLE_SKIP: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    APP_COMMIT_SHA: z.string().trim().min(1).optional(),
    DATABASE_URL: databaseUrlSchema,
    CORS_ORIGINS: z
      .string()
      .min(1)
      .transform((value) => value.split(',').map((origin) => origin.trim()))
      .pipe(z.array(corsOriginSchema).min(1)),
    JWT_ACCESS_SECRET: z.string().trim().min(32),
    JWT_REFRESH_SECRET: z.string().trim().min(32),
    CSRF_SECRET: z.string().trim().min(32),
    INGRESS_SHARED_SECRET: z.string().trim().min(32),
    PUBLIC_HOSTNAMES: hostnameListSchema.default([
      'www.tumbass.my.id',
      'www.tumbass.localhost',
    ]),
    PLATFORM_HOSTNAMES: hostnameListSchema.default([
      'admin.tumbass.my.id',
      'admin.tumbass.localhost',
    ]),
    LOCAL_DEV_TENANT_HOSTNAME: z
      .string()
      .trim()
      .toLowerCase()
      .default('banyubening.tumbass.localhost'),
    PLATFORM_ADMIN_EMAIL: z.email(),
    PLATFORM_ADMIN_PASSWORD: z.string().min(12).max(128),
    PLATFORM_SESSION_SECRET: z.string().trim().min(32),
    PLATFORM_SESSION_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(300)
      .max(86_400)
      .default(1800),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(1800),
    JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(604800),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    CENTRIFUGO_URL: z.url().optional(),
    CENTRIFUGO_API_KEY: z.string().trim().min(1).optional(),
    CENTRIFUGO_PUBLIC_URL: z.url().optional(),
    CENTRIFUGO_TOKEN_SECRET: z.string().trim().min(32).optional(),
    S3_ENDPOINT: z.url().optional(),
    S3_PUBLIC: z.url().optional(),
    S3_REGION: z.string().trim().min(1).optional(),
    S3_BUCKET: z.string().trim().min(1).optional(),
    S3_ACCESS_KEY: z.string().trim().min(1).optional(),
    S3_SECRET_KEY: z.string().trim().min(1).optional(),
    S3_FORCE_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    BREVO_API_KEY: z.string().trim().min(1).optional(),
    BREVO_FROM_NAME: z.string().trim().min(1).optional(),
    BREVO_FROM_ADDRESS: z.email().optional(),
    WAHA_ENDPOINT: z.url().optional(),
    WAHA_API_KEY: z.string().trim().min(1).optional(),
    WAHA_SESSION_ID: z.string().trim().min(1).optional(),
    DUMP_EMAIL: z.email().optional(),
    CHAT_SESSION_PRIVATE_KEY: pemSchema('PRIVATE KEY').optional(),
    CHAT_SESSION_PUBLIC_KEY: pemSchema('PUBLIC KEY').optional(),
    CHAT_SESSION_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(300)
      .max(14_400)
      .default(7200),
    CHATBOT_SERVICE_TOKEN: z.string().trim().min(32).optional(),
    CHATBOT_URL: z.url().optional(),
    SENTIMENT_API_URL: z.url().optional(),
    SENTIMENT_SERVICE_TOKEN: z.string().trim().min(32).optional(),
    FORECAST_API_URL: z.url().optional(),
    FORECAST_SERVICE_TOKEN: z.string().trim().min(32).optional(),
    PAYMENT_CUSTOM_FIELD_URL: z.url().optional(),
    MIDTRANS_CLIENT_KEY: z.string().trim().min(1).optional(),
    MIDTRANS_SERVER_KEY: z.string().trim().min(1).optional(),
    MIDTRANS_IS_PRODUCTION: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  })
  .superRefine((env, context) => {
    const centrifugo = [
      env.CENTRIFUGO_URL,
      env.CENTRIFUGO_API_KEY,
      env.CENTRIFUGO_PUBLIC_URL,
      env.CENTRIFUGO_TOKEN_SECRET,
    ];
    if (centrifugo.some(Boolean) && !centrifugo.every(Boolean)) {
      context.addIssue({
        code: 'custom',
        path: ['CENTRIFUGO_URL'],
        message:
          'CENTRIFUGO_URL, CENTRIFUGO_API_KEY, CENTRIFUGO_PUBLIC_URL, and CENTRIFUGO_TOKEN_SECRET must be configured together',
      });
    }

    const chatbot = [
      env.CHAT_SESSION_PRIVATE_KEY,
      env.CHAT_SESSION_PUBLIC_KEY,
      env.CHATBOT_SERVICE_TOKEN,
      env.CHATBOT_URL,
    ];
    if (chatbot.some(Boolean) && !chatbot.every(Boolean)) {
      context.addIssue({
        code: 'custom',
        path: ['CHATBOT_URL'],
        message:
          'CHAT_SESSION_PRIVATE_KEY, CHAT_SESSION_PUBLIC_KEY, CHATBOT_SERVICE_TOKEN, and CHATBOT_URL must be configured together',
      });
    }

    if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) {
      context.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true in production',
      });
    }

    if (env.NODE_ENV === 'production' && env.COOKIE_SAME_SITE === 'none') {
      context.addIssue({
        code: 'custom',
        path: ['COOKIE_SAME_SITE'],
        message:
          'COOKIE_SAME_SITE must be lax or strict for the same-origin frontend proxy',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;
