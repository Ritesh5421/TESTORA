import { z } from 'zod';

const booleanString = z
  .string()
  .optional()
  .transform((value) => value === 'true' || value === '1');

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4_000),
  DATABASE_URL: z.string().min(1),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.string().default('info'),
  ENABLE_WORKER: z
    .string()
    .optional()
    .transform((value) => value !== 'false' && value !== '0'),
  MAX_CONCURRENT_RUNS: z.coerce.number().int().min(1).max(4).default(1),
  ALLOW_PRIVATE_TARGETS: booleanString,
  STORAGE_DIR: z.string().min(1).default('./storage'),
  WTA_API_URL: z.string().optional(),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(600),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).default(60_000),
});

export type AppConfig = {
  nodeEnv: string;
  host: string;
  port: number;
  databaseUrl: string;
  frontendOrigin: string;
  logLevel: string;
  enableWorker: boolean;
  maxConcurrentRuns: number;
  allowPrivateTargets: boolean;
  storageDir: string;
  rateLimitMax: number;
  rateLimitWindowMs: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return {
    nodeEnv: parsed.data.NODE_ENV,
    host: parsed.data.HOST,
    port: parsed.data.PORT,
    databaseUrl: parsed.data.DATABASE_URL,
    frontendOrigin: parsed.data.FRONTEND_ORIGIN,
    logLevel: parsed.data.LOG_LEVEL,
    enableWorker: parsed.data.ENABLE_WORKER,
    maxConcurrentRuns: parsed.data.MAX_CONCURRENT_RUNS,
    allowPrivateTargets: parsed.data.ALLOW_PRIVATE_TARGETS,
    storageDir: parsed.data.STORAGE_DIR,
    rateLimitMax: parsed.data.RATE_LIMIT_MAX,
    rateLimitWindowMs: parsed.data.RATE_LIMIT_WINDOW_MS,
  };
}
