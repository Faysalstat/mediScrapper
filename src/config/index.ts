import { z } from 'zod';
import { config as loadDotenv } from 'dotenv';

loadDotenv();

const envSchema = z.object({
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1),

  BROWSER_PROFILE_DIR: z.string().default('./data/browser-profile'),
  SNAPSHOT_DIR: z.string().default('./data/snapshots'),

  RATE_LIMIT_MIN_INTERVAL_MS: z.coerce.number().int().nonnegative().default(700),
  RATE_LIMIT_JITTER_MS: z.coerce.number().int().nonnegative().default(500),

  CAPTCHA_WAIT_TIMEOUT_MS: z.coerce.number().int().positive().default(600_000),
  FAILURE_RATE_ALERT_THRESHOLD: z.coerce.number().min(0).max(1).default(0.05),

  REFRESH_INTERVAL_STANDARD_DAYS: z.coerce.number().int().positive().default(30),
  REFRESH_INTERVAL_POPULAR_DAYS: z.coerce.number().int().positive().default(7),
  BRAND_DEACTIVATE_AFTER_FAILURES: z.coerce.number().int().positive().default(3),
  BRAND_DEACTIVATE_AFTER_MISSING_WALKS: z.coerce.number().int().positive().default(2),

  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  LOG_DIR: z.string().default('./logs'),

  API_PORT: z.coerce.number().int().positive().default(3000),
});

export type Config = z.infer<typeof envSchema>;

function loadConfig(): Config {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid environment configuration:');
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    }
    throw new Error('Environment validation failed. Check .env against .env.example.');
  }
  return parsed.data;
}

export const config = loadConfig();
