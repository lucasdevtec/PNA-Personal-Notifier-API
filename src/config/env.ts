import 'dotenv/config';
import { z } from 'zod';

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((value) => {
    if (typeof value === 'boolean') return value;
    return value.toLowerCase() === 'true' || value === '1';
  });

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['verbose', 'debug', 'log', 'warn', 'error']).default('log'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  VALKEY_HOST: z.string().min(1).default('localhost'),
  VALKEY_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
  VALKEY_PASSWORD: z.string().optional().default(''),
  VALKEY_DB: z.coerce.number().int().min(0).max(15).default(0),

  ADMIN_API_KEY: z
    .string()
    .min(16, 'ADMIN_API_KEY must be at least 16 characters long'),
  API_KEY_PEPPER: z
    .string()
    .min(16, 'API_KEY_PEPPER must be at least 16 characters long'),

  DEFAULT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(30),

  WHATSAPP_RECIPIENT_NUMBER: z
    .string()
    .regex(/^\d{10,15}$/, 'WHATSAPP_RECIPIENT_NUMBER must contain 10 to 15 digits (country code + number)'),

  MESSAGING_PROVIDER: z.enum(['evolution']).default('evolution'),

  EVOLUTION_API_URL: z.string().url('EVOLUTION_API_URL must be a valid URL'),
  EVOLUTION_API_KEY: z.string().min(1, 'EVOLUTION_API_KEY is required'),
  EVOLUTION_INSTANCE_NAME: z.string().min(1, 'EVOLUTION_INSTANCE_NAME is required'),
  EVOLUTION_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  EVOLUTION_AUTO_RECONNECT: booleanFromEnv.default(true),
  EVOLUTION_WEBHOOK_SECRET: z
    .string()
    .min(16, 'EVOLUTION_WEBHOOK_SECRET must be at least 16 characters long'),

  EXAMPLE_WEBHOOK_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  INBOUND_WEBHOOK_MAX_SKEW_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),

  QUEUE_NAME: z.string().min(1).default('notifications'),
  QUEUE_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  QUEUE_BACKOFF_DELAY_MS: z.coerce.number().int().min(500).max(300000).default(3000),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(1),
  WORKER_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(60).default(1),
  WORKER_RATE_LIMIT_DURATION_MS: z.coerce.number().int().min(100).max(60000).default(1500),
});

export type AppEnv = z.infer<typeof envSchema>;

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
