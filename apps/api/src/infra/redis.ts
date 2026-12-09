import { Redis } from 'ioredis';
import type { Logger } from '@/lib/logger';

const ERROR_LOG_INTERVAL_MS = 10_000;

export function createRedisClient(url: string, logger: Logger): Redis {
  const client = new Redis(url, { maxRetriesPerRequest: 1, connectTimeout: 2_000 });

  // ioredis emits an error on every failed reconnect; log at most one every 10 seconds.
  let lastLoggedAt = 0;
  client.on('error', (err) => {
    const now = Date.now();
    if (now - lastLoggedAt >= ERROR_LOG_INTERVAL_MS) {
      lastLoggedAt = now;
      logger.warn({ err }, 'redis error');
    }
  });
  return client;
}
