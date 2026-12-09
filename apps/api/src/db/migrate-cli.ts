import { loadEnv } from '@/config/env';
import { createDatabase } from '@/db/client';
import { runMigrations } from '@/db/migrator';
import { createPostgresPool } from '@/infra/postgres';
import { createLogger } from '@/lib/logger';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
const pool = createPostgresPool(env.DATABASE_URL, logger);

try {
  await runMigrations(createDatabase(pool));
  logger.info('migrations applied');
} catch (err) {
  logger.error({ err }, 'migration failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
