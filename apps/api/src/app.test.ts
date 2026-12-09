import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { apiErrorSchema, healthResponseSchema } from '@collab/shared';
import { createApp } from '@/app';
import { createLogger } from '@/lib/logger';
import { createTestContext, testEnv } from '../test/helpers';

const ctx = createTestContext();
afterAll(() => ctx.close());

const up = () => Promise.resolve('ok');
const down = () => Promise.reject(new Error('unreachable'));

describe('GET /api/health', () => {
  it('returns 200 when Postgres and Redis respond', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(healthResponseSchema.parse(res.body).status).toBe('ok');
  });

  it('returns 503 with a valid body when a dependency is down', async () => {
    const app = createApp({
      env: testEnv,
      db: ctx.db,
      collaboration: ctx.collaboration,
      logger: createLogger('silent'),
      checks: { postgres: up, redis: down },
    });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    const body = healthResponseSchema.parse(res.body);
    expect(body.status).toBe('degraded');
    expect(body.checks.redis).toBe('down');
  });
});

describe('error responses', () => {
  it('returns the shared error shape for unknown routes', async () => {
    const res = await request(ctx.app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(apiErrorSchema.parse(res.body).code).toBe('NOT_FOUND');
  });

  it('returns 400 for malformed JSON bodies', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{not json');
    expect(res.status).toBe(400);
    expect(apiErrorSchema.parse(res.body).code).toBe('BAD_REQUEST');
  });
});

describe('security headers', () => {
  it('sets helmet defaults and hides the framework', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
