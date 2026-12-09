import pg from 'pg';
import type { Pool } from 'pg';
import type { Logger } from '@/lib/logger';

export function createPostgresPool(connectionString: string, logger: Logger): Pool {
  const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000, });
  pool.on('error', (err) => logger.error({ err }, 'postgres pool error'));
  return pool;
}
