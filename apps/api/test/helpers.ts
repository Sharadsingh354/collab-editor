import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import pg from 'pg';
import request, { type Response } from 'supertest';
import type { PublicUser } from '@collab/shared';
import { createApp, type AppDeps } from '@/app';
import { parseEnv } from '@/config/env';
import { createDatabase } from '@/db/client';
import { createLogger } from '@/lib/logger';
import { createInProcessBus, type Bus } from '@/modules/collaboration/bus';
import { createCollaborationServer } from '@/modules/collaboration/server';
import type { HubOptions } from '@/modules/collaboration/session';
import { createMemoryTicketStore, type TicketStore } from '@/modules/collaboration/ticket-store';
import type { UpdatesRepository } from '@/modules/collaboration/updates.repository';
import type { VersionsRepository } from '@/modules/versions/versions.repository';
import type { PasswordHasher } from '@/modules/auth/passwords';
import { TEST_DATABASE_URL } from './test-config';

export const WEB_ORIGIN = 'http://localhost:5173';

export const testEnv = parseEnv({
  NODE_ENV: 'test',
  DATABASE_URL: TEST_DATABASE_URL,
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN,
  JWT_ACCESS_SECRET: 't'.repeat(32),
  JWT_REFRESH_SECRET: 'u'.repeat(32),
});

/** Trivial reversible "hash" so route tests do not pay for argon2 on every request. */
export const fastHasher: PasswordHasher = {
  hash: async (password) => `hash:${password}`,
  verify: async (hash, password) => hash === `hash:${password}`,
};

const GENEROUS = { windowMs: 60_000, limit: 10_000 };

/** Fast timers so collaboration tests do not have to wait for production-sized delays. */
export const FAST_HUB_OPTIONS: Partial<HubOptions> = {
  persistDebounceMs: 10,
  retryBaseMs: 20,
  retryMaxMs: 60,
  compactionThreshold: 5,
  compactionIntervalMs: 60_000,
  evictDelayMs: 50,
  heartbeatMs: 5_000,
  versionIntervalMs: 60_000,
  versionUpdateThreshold: 4,
};

export interface TestContextOptions extends Partial<
  Pick<AppDeps, 'now' | 'rateLimits' | 'imageStorage'>
> {
  /** Share these between contexts to simulate several server instances. */
  bus?: Bus;
  tickets?: TicketStore;
  hubOptions?: Partial<HubOptions>;
  /** Overrides parts of the test environment (for example NODE_ENV: 'production'). */
  env?: Partial<typeof testEnv>;
  updates?: UpdatesRepository;
  versions?: VersionsRepository;
}

export function createTestContext(overrides: TestContextOptions = {}) {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
  const db = createDatabase(pool);
  const logger = createLogger('silent');
  const collaboration = createCollaborationServer({
    db,
    logger,
    bus: overrides.bus ?? createInProcessBus(),
    tickets: overrides.tickets ?? createMemoryTicketStore(),
    webOrigin: WEB_ORIGIN,
    options: { ...FAST_HUB_OPTIONS, ...overrides.hubOptions },
    ...(overrides.updates ? { updates: overrides.updates } : {}),
    ...(overrides.versions ? { versions: overrides.versions } : {}),
  });
  const app = createApp({
    env: { ...testEnv, ...overrides.env },
    db,
    logger,
    collaboration,
    checks: { postgres: () => pool.query('SELECT 1'), redis: async () => 'ok' },
    hasher: fastHasher,
    imageStorage: overrides.imageStorage,
    now: overrides.now,
    rateLimits: {
      credentials: GENEROUS,
      refresh: GENEROUS,
      uploads: GENEROUS,
      tickets: GENEROUS,
      links: GENEROUS,
      ...overrides.rateLimits,
    },
  });

  return {
    app,
    db,
    pool,
    collaboration,
    reset: () => pool.query('TRUNCATE users RESTART IDENTITY CASCADE'),
    close: async () => {
      await collaboration.shutdown();
      await pool.end();
    },
  };
}

/** Cookie name -> value from a response's Set-Cookie headers (a cleared cookie has value ""). */
export function cookiesFrom(res: Response): Record<string, string> {
  const raw = res.headers['set-cookie'] as string[] | string | undefined;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const jar: Record<string, string> = {};
  for (const line of list) {
    const pair = line.split(';')[0] ?? '';
    const eq = pair.indexOf('=');
    if (eq > 0) jar[pair.slice(0, eq)] = decodeURIComponent(pair.slice(eq + 1));
  }
  return jar;
}

export function cookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
}

/** The raw Set-Cookie line for one cookie, for asserting attributes such as HttpOnly and Path. */
export function setCookieLine(res: Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as string[] | string | undefined;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list.find((line) => line.startsWith(`${name}=`));
}

export const validRegistration = {
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
  password: 'correct horse battery',
};

export interface TestUser {
  cookie: string;
  user: PublicUser;
}

/** Registers an account and returns its id and a ready-to-send Cookie header. */
export async function signUp(
  app: Express,
  email = 'ada@example.com',
  displayName = 'Ada Lovelace',
): Promise<TestUser> {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ email, displayName, password: validRegistration.password });
  if (res.status !== 201) throw new Error(`sign-up failed: ${res.status} ${res.text}`);
  return { cookie: cookieHeader(cookiesFrom(res)), user: res.body.user as PublicUser };
}

/** Shares a document directly in the database (the sharing API arrives in Phase 5). */
export async function grantRole(
  pool: pg.Pool,
  documentId: string,
  userId: string,
  role: 'editor' | 'viewer',
): Promise<void> {
  await pool.query(
    'INSERT INTO document_permissions (document_id, user_id, role) VALUES ($1, $2, $3)',
    [documentId, userId, role],
  );
}

export type TestContext = ReturnType<typeof createTestContext>;

/** Serves a test context over real HTTP + WebSocket on a free port. */
export async function listen(
  ctx: TestContext,
): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer(ctx.app);
  ctx.collaboration.attach(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
