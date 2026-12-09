import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestContext,
  signUp,
  validRegistration,
  WEB_ORIGIN,
  type TestUser,
} from '../../test/helpers';
import { ROUTES, routeKey } from './route-table';

const ctx = createTestContext();
afterAll(() => ctx.close());
beforeEach(() => ctx.reset());

const UUID = '00000000-0000-4000-8000-000000000000';
const concrete = (path: string) =>
  path
    .replace(':documentId', UUID)
    .replace(':userId', UUID)
    .replace(':versionId', UUID)
    .replace(':token', 'x');

const send = (app: typeof ctx.app, method: string, url: string) =>
  (request(app) as unknown as Record<string, (u: string) => request.Test>)[method.toLowerCase()]!(
    url,
  );

describe('authentication on every route', () => {
  it.each(ROUTES.map((route) => [routeKey(route), route] as const))(
    '%s answers an anonymous caller as documented',
    async (_name, route) => {
      const res = await send(ctx.app, route.method, concrete(route.path));
      expect(res.status).toBe(route.anonymous);
    },
  );
});

describe('response headers', () => {
  it('sets the hardening headers on API responses', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toBeTruthy();
    expect(res.headers['content-security-policy']).toBeTruthy();
    expect(res.headers['referrer-policy']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('CORS', () => {
  it('allows only the web origin, with credentials', async () => {
    const allowed = await request(ctx.app).get('/api/health').set('Origin', WEB_ORIGIN);
    expect(allowed.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const foreign = await request(ctx.app).get('/api/health').set('Origin', 'https://evil.example');
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers a preflight from another site without granting anything', async () => {
    const res = await request(ctx.app)
      .options('/api/documents')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'DELETE');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('session cookies in production', () => {
  it('are Secure, HttpOnly and SameSite', async () => {
    const production = createTestContext({ env: { NODE_ENV: 'production' } });
    try {
      const res = await request(production.app).post('/api/auth/register').send(validRegistration);
      expect(res.status).toBe(201);
      const cookies = (res.headers['set-cookie'] as unknown as string[]) ?? [];
      expect(cookies).toHaveLength(2);
      for (const cookie of cookies) {
        expect(cookie.includes('Secure')).toBe(true);
        expect(cookie.includes('HttpOnly')).toBe(true);
        expect(cookie.includes('SameSite=Lax')).toBe(true);
      }
    } finally {
      await production.close();
    }
  });
});

describe('hostile input', () => {
  let ada: TestUser;
  beforeEach(async () => {
    ada = await signUp(ctx.app);
  });

  it('rejects an oversized JSON body', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'a@b.co', password: 'x'.repeat(2 * 1024 * 1024) });
    expect(res.status).toBe(413);
  });

  it('treats SQL in a search or an id as plain text', async () => {
    await request(ctx.app).post('/api/documents').set('Cookie', ada.cookie).send({ title: 'Real' });

    const search = await request(ctx.app)
      .get(`/api/documents?query=${encodeURIComponent("'; DROP TABLE users; --")}`)
      .set('Cookie', ada.cookie);
    expect(search.status).toBe(200);
    expect(search.body.documents).toEqual([]);

    const byId = await request(ctx.app)
      .get(`/api/documents/${encodeURIComponent("' OR 1=1 --")}`)
      .set('Cookie', ada.cookie);
    expect(byId.status).toBe(404);

    const { rows } = await ctx.pool.query('SELECT count(*)::int AS n FROM users');
    expect(rows[0].n).toBe(1);
  });

  it('ignores fields a caller should not be able to set (no mass assignment)', async () => {
    const before = (await ctx.pool.query('SELECT email, password_hash FROM users')).rows[0];
    const res = await request(ctx.app).patch('/api/auth/me').set('Cookie', ada.cookie).send({
      displayName: 'Renamed',
      email: 'evil@example.com',
      passwordHash: 'x',
      id: UUID,
      role: 'owner',
    });
    expect(res.status).toBe(200);
    expect(res.body.user.displayName).toBe('Renamed');

    const after = (await ctx.pool.query('SELECT email, password_hash FROM users')).rows[0];
    expect(after).toEqual(before);
  });

  it('stores script in a title as inert text, served as JSON that browsers will not sniff', async () => {
    const payload = '<img src=x onerror=alert(1)>';
    const created = await request(ctx.app)
      .post('/api/documents')
      .set('Cookie', ada.cookie)
      .send({ title: payload });
    expect(created.body.document.title).toBe(payload);
    expect(created.headers['content-type']).toContain('application/json');
    expect(created.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('rate limits beyond sign-in', () => {
  const limited = (key: 'refresh' | 'tickets' | 'uploads' | 'links') =>
    createTestContext({ rateLimits: { [key]: { windowMs: 60_000, limit: 2 } } });

  it('limit refresh attempts', async () => {
    const c = limited('refresh');
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 3; i++)
        statuses.push((await request(c.app).post('/api/auth/refresh')).status);
      expect(statuses).toEqual([401, 401, 429]);
    } finally {
      await c.close();
    }
  });

  it('limit ticket requests', async () => {
    const c = limited('tickets');
    try {
      const user = await signUp(c.app);
      const doc = await request(c.app).post('/api/documents').set('Cookie', user.cookie).send({});
      const url = `/api/documents/${doc.body.document.id}/ticket`;
      const statuses: number[] = [];
      for (let i = 0; i < 3; i++)
        statuses.push((await request(c.app).post(url).set('Cookie', user.cookie)).status);
      expect(statuses).toEqual([200, 200, 429]);
    } finally {
      await c.close();
    }
  });

  it('limit uploads, before looking at the file', async () => {
    const c = limited('uploads');
    try {
      const user = await signUp(c.app);
      const statuses: number[] = [];
      for (let i = 0; i < 3; i++) {
        statuses.push(
          (await request(c.app).post('/api/uploads/image').set('Cookie', user.cookie)).status,
        );
      }
      expect(statuses[2]).toBe(429);
      expect(statuses[0]).not.toBe(429);
    } finally {
      await c.close();
    }
  });

  it('limit attempts to follow invite links, so tokens cannot be brute-forced', async () => {
    const c = limited('links');
    try {
      const user = await signUp(c.app);
      const statuses: number[] = [];
      for (let i = 0; i < 3; i++) {
        statuses.push(
          (await request(c.app).post('/api/links/guess/accept').set('Cookie', user.cookie)).status,
        );
      }
      expect(statuses).toEqual([404, 404, 429]);
    } finally {
      await c.close();
    }
  });
});
