import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import {
  COLLAB_DOC_EVICT_DELAY_MS,
  VERSION_INTERVAL_MS,
  VERSION_UPDATE_THRESHOLD,
} from '@collab/shared';

const DEV_SECRET_MARKER = 'dev-only';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_ORIGIN: z.url().default('http://localhost:5173'),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL'),
    REDIS_URL: z.string().regex(/^rediss?:\/\//, 'must be a redis:// URL'),
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
    JWT_REFRESH_SECRET: z.string().min(32, 'must be at least 32 characters'),
    /** How many reverse proxies sit in front of the API (so rate limits see the real client IP). */
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    /** Multiplies every rate limit. Leave at 1 in production; raise it for load tests and e2e runs. */
    RATE_LIMIT_SCALE: z.coerce.number().int().min(1).max(1000).default(1),
    // Collaboration tuning. The defaults are the product's behaviour; tests shorten them.
    COLLAB_EVICT_DELAY_MS: z.coerce.number().int().min(0).default(COLLAB_DOC_EVICT_DELAY_MS),
    COLLAB_VERSION_INTERVAL_MS: z.coerce.number().int().min(1).default(VERSION_INTERVAL_MS),
    COLLAB_VERSION_UPDATE_THRESHOLD: z.coerce
      .number()
      .int()
      .min(1)
      .default(VERSION_UPDATE_THRESHOLD),
    CLOUDINARY_URL: z
      .string()
      .regex(
        /^cloudinary:\/\/[^:@/]+:[^:@/]+@[^/]+$/,
        'must look like cloudinary://KEY:SECRET@CLOUD_NAME',
      )
      .optional(),
  })
  .refine((env) => env.JWT_ACCESS_SECRET !== env.JWT_REFRESH_SECRET, {
    message: 'must differ from JWT_ACCESS_SECRET',
    path: ['JWT_REFRESH_SECRET'],
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      (!env.JWT_ACCESS_SECRET.includes(DEV_SECRET_MARKER) &&
        !env.JWT_REFRESH_SECRET.includes(DEV_SECRET_MARKER)),
    {
      message: `secrets containing "${DEV_SECRET_MARKER}" are not allowed in production`,
      path: ['JWT_ACCESS_SECRET'],
    },
  );

export type Env = z.infer<typeof envSchema>;

/** Validates a raw environment. Blank values count as unset so `FOO=` in .env uses the default. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ''),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}

/** Loads the repo-root .env file (if present), then validates process.env. */
export function loadEnv(): Env {
  loadDotenv({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)), quiet: true });
  return parseEnv(process.env);
}
