import { createApp } from '@/app';
import { loadEnv, type Env } from '@/config/env';
import { createDatabase } from '@/db/client';
import { createPostgresPool } from '@/infra/postgres';
import { createRedisClient } from '@/infra/redis';
import { createLogger } from '@/lib/logger';
import { createRedisBus } from '@/modules/collaboration/bus';
import { createCollaborationServer } from '@/modules/collaboration/server';
import { createRedisTicketStore } from '@/modules/collaboration/ticket-store';
import { parseCloudinaryUrl } from '@/modules/uploads/cloudinary-url';
import { createCloudinaryStorage } from '@/modules/uploads/image-storage';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function readEnvOrExit(): Env {
  try {
    return loadEnv();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    console.error('Copy .env.example to .env and fill in the missing values.');
    process.exit(1);
  }
}

const env = readEnvOrExit();
const logger = createLogger(env.LOG_LEVEL);
const pool = createPostgresPool(env.DATABASE_URL, logger);
const redis = createRedisClient(env.REDIS_URL, logger);

const imageStorage = env.CLOUDINARY_URL
  ? createCloudinaryStorage(parseCloudinaryUrl(env.CLOUDINARY_URL))
  : undefined;
if (!imageStorage) {
  logger.warn('CLOUDINARY_URL is not set: image uploads are disabled (insert by link still works)');
}

const db = createDatabase(pool);

// A Redis connection in subscriber mode cannot run other commands, so the bus gets its own.
const redisSubscriber = redis.duplicate();
redisSubscriber.on('error', (err) => logger.warn({ err }, 'redis subscriber error'));

const collaboration = createCollaborationServer({
  db,
  logger,
  bus: createRedisBus(redis, redisSubscriber),
  tickets: createRedisTicketStore(redis),
  webOrigin: new URL(env.WEB_ORIGIN).origin,
  options: {
    evictDelayMs: env.COLLAB_EVICT_DELAY_MS,
    versionIntervalMs: env.COLLAB_VERSION_INTERVAL_MS,
    versionUpdateThreshold: env.COLLAB_VERSION_UPDATE_THRESHOLD,
  },
});

const app = createApp({
  env,
  imageStorage,
  db,
  logger,
  collaboration,
  checks: {
    postgres: () => pool.query('SELECT 1'),
    redis: () => redis.ping(),
  },
});

const server = app.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT, env: env.NODE_ENV }, 'api listening');
});
collaboration.attach(server);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  setTimeout(() => {
    logger.error('shutdown timed out, forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  // Open WebSockets keep an HTTP server from closing, and unsaved edits must reach the database
  // before it goes away, so the collaboration server shuts down first.
  await collaboration.shutdown();
  server.close(() => {
    void Promise.allSettled([pool.end(), redis.quit(), redisSubscriber.quit()]).then(() =>
      process.exit(0),
    );
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
