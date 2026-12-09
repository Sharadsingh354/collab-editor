import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema, authResponseSchema } from '@collab/shared';
import {
  cookieHeader,
  cookiesFrom,
  createTestContext,
  setCookieLine,
  validRegistration,
  WEB_ORIGIN,
} from '../../../test/helpers';

// The clock is shared with the app so tests can age tokens without sleeping.
let current = new Date();
const ctx = createTestContext({ now: () => current });

beforeEach(async () => {
  current = new Date();
  await ctx.reset();
});
afterAll(() => ctx.close());

const api = () => request(ctx.app);
const advance = (minutes: number) => {
  current = new Date(current.getTime() + minutes * 60_000);
};

async function register(body: Record<string, unknown> = validRegistration) {
  return api().post('/api/auth/register').send(body);
}

describe('POST /api/auth/register', () => {
  it('creates the account, returns the public user, and sets httpOnly cookies', async () => {
    const res = await register();
    expect(res.status).toBe(201);

    const { user } = authResponseSchema.parse(res.body);
    expect(user.email).toBe('ada@example.com');
    expect(user.displayName).toBe('Ada Lovelace');
    expect(JSON.stringify(res.body).includes('password')).toBe(false);

    const access = setCookieLine(res, 'access_token') ?? '';
    const refresh = setCookieLine(res, 'refresh_token') ?? '';
    expect(access.includes('HttpOnly')).toBe(true);
    expect(refresh.includes('HttpOnly')).toBe(true);
    expect(refresh.includes('Path=/api/auth')).toBe(true);
    expect(access.includes('SameSite=Lax')).toBe(true);
  });

  // it('never stores the password in plaintext', async () => {
  //   await register();
  //   const { rows } = await ctx.pool.query('SELECT password_hash FROM users');
  //   expect(rows[0].password_hash).not.toBe(validRegistration.password);
  //   expect(String(rows[0].password_hash).includes(validRegistration.password)).toBe(false);
  // });

  it('normalises the email and trims the display name', async () => {
    const res = await register({
      ...validRegistration,
      email: '  ADA@Example.com ',
      displayName: '  Ada  ',
    });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('ada@example.com');
    expect(res.body.user.displayName).toBe('Ada');
  });

  it('rejects a duplicate email regardless of case', async () => {
    await register();
    const res = await register({ ...validRegistration, email: 'ADA@example.com' });
    expect(res.status).toBe(409);
    expect(apiErrorSchema.parse(res.body).code).toBe('CONFLICT');
  });

  it('reports which fields are invalid', async () => {
    const res = await register({ email: 'nope', displayName: '', password: 'short' });
    expect(res.status).toBe(400);
    const body = apiErrorSchema.parse(res.body);
    expect(body.code).toBe('VALIDATION_FAILED');
    const fields = (body.details as { fields: Record<string, string> }).fields;
    expect(Object.keys(fields).sort()).toEqual(['displayName', 'email', 'password']);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await register();
  });

  it('signs in with the right credentials', async () => {
    const res = await api()
      .post('/api/auth/login')
      .send({ email: 'Ada@Example.com', password: validRegistration.password });
    expect(res.status).toBe(200);
    expect(authResponseSchema.parse(res.body).user.email).toBe('ada@example.com');
    expect(cookiesFrom(res).access_token).toBeTruthy();
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrongPassword = await api()
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'not the password' });
    const unknownEmail = await api()
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: validRegistration.password });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(cookiesFrom(wrongPassword).access_token).toBeUndefined();
  });
});

describe('GET /api/auth/me', () => {
  it('rejects requests without a session', async () => {
    const res = await api().get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(apiErrorSchema.parse(res.body).code).toBe('UNAUTHENTICATED');
  });

  it('returns the signed-in user', async () => {
    const jar = cookiesFrom(await register());
    const res = await api().get('/api/auth/me').set('Cookie', cookieHeader(jar));
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('ada@example.com');
  });

  it('rejects a tampered access token', async () => {
    const jar = cookiesFrom(await register());
    const forged = { ...jar, access_token: `${jar.access_token}x` };
    const res = await api().get('/api/auth/me').set('Cookie', cookieHeader(forged));
    expect(res.status).toBe(401);
  });

  it('rejects an expired access token', async () => {
    const jar = cookiesFrom(await register());
    advance(16);
    const res = await api().get('/api/auth/me').set('Cookie', cookieHeader(jar));
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/refresh', () => {
  it('rotates the refresh token and issues a working access token', async () => {
    const first = cookiesFrom(await register());
    advance(16);

    const res = await api().post('/api/auth/refresh').set('Cookie', cookieHeader(first));
    expect(res.status).toBe(200);
    const second = cookiesFrom(res);
    expect(second.refresh_token).toBeTruthy();
    expect(second.refresh_token === first.refresh_token).toBe(false);

    const me = await api().get('/api/auth/me').set('Cookie', cookieHeader(second));
    expect(me.status).toBe(200);
  });

  it('treats a reused refresh token as theft and revokes the whole session', async () => {
    const first = cookiesFrom(await register());
    const rotated = cookiesFrom(
      await api().post('/api/auth/refresh').set('Cookie', cookieHeader(first)),
    );

    // The old token is presented again, as an attacker holding a stolen copy would.
    const replay = await api().post('/api/auth/refresh').set('Cookie', cookieHeader(first));
    expect(replay.status).toBe(401);

    // The legitimate, newer token no longer works either.
    const afterTheft = await api().post('/api/auth/refresh').set('Cookie', cookieHeader(rotated));
    expect(afterTheft.status).toBe(401);
  });

  it('rejects a request with no refresh cookie and clears the cookies', async () => {
    const res = await api().post('/api/auth/refresh');
    expect(res.status).toBe(401);
    expect(setCookieLine(res, 'refresh_token')?.includes('Expires=')).toBe(true);
  });

  it('rejects an expired refresh token', async () => {
    const jar = cookiesFrom(await register());
    advance(8 * 24 * 60);
    const res = await api().post('/api/auth/refresh').set('Cookie', cookieHeader(jar));
    expect(res.status).toBe(401);
  });

  it('rejects a refresh token the server never issued', async () => {
    const res = await api()
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader({ refresh_token: 'made-up-token' }));
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('clears the cookies and invalidates the refresh token', async () => {
    const jar = cookiesFrom(await register());
    const res = await api().post('/api/auth/logout').set('Cookie', cookieHeader(jar));
    expect(res.status).toBe(204);
    expect(cookiesFrom(res).access_token).toBe('');

    const refresh = await api().post('/api/auth/refresh').set('Cookie', cookieHeader(jar));
    expect(refresh.status).toBe(401);
  });

  it('succeeds even when nobody is signed in', async () => {
    expect((await api().post('/api/auth/logout')).status).toBe(204);
  });
});

describe('PATCH /api/auth/me', () => {
  it('updates the display name and avatar', async () => {
    const jar = cookiesFrom(await register());
    const res = await api()
      .patch('/api/auth/me')
      .set('Cookie', cookieHeader(jar))
      .send({ displayName: 'Ada L.', avatarUrl: 'https://cdn.example.com/ada.png' });
    expect(res.status).toBe(200);
    expect(res.body.user.displayName).toBe('Ada L.');
    expect(res.body.user.avatarUrl).toBe('https://cdn.example.com/ada.png');

    const cleared = await api()
      .patch('/api/auth/me')
      .set('Cookie', cookieHeader(jar))
      .send({ avatarUrl: null });
    expect(cleared.body.user.avatarUrl).toBeNull();
  });

  it('requires a session and valid input', async () => {
    expect((await api().patch('/api/auth/me').send({ displayName: 'x' })).status).toBe(401);

    const jar = cookiesFrom(await register());
    const empty = await api().patch('/api/auth/me').set('Cookie', cookieHeader(jar)).send({});
    expect(empty.status).toBe(400);
    const badUrl = await api()
      .patch('/api/auth/me')
      .set('Cookie', cookieHeader(jar))
      .send({ avatarUrl: 'javascript:alert(1)' });
    expect(badUrl.status).toBe(400);
  });
});

describe('request protections', () => {
  it('does not cache auth responses', async () => {
    const res = await api().get('/api/auth/me');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('rejects state-changing requests from another origin', async () => {
    const res = await api()
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'ada@example.com', password: 'x' });
    expect(res.status).toBe(403);
    expect(apiErrorSchema.parse(res.body).code).toBe('FORBIDDEN');
  });

  it('accepts state-changing requests from the web origin', async () => {
    const res = await api()
      .post('/api/auth/login')
      .set('Origin', WEB_ORIGIN)
      .send({ email: 'ada@example.com', password: 'x' });
    expect(res.status).toBe(401); // reaches the handler; the credentials are simply wrong
  });
});

describe('rate limiting', () => {
  it('returns 429 once the sign-in budget is spent', async () => {
    const limited = createTestContext({
      rateLimits: { credentials: { windowMs: 60_000, limit: 2 } },
    });
    try {
      const attempt = () =>
        request(limited.app)
          .post('/api/auth/login')
          .send({ email: 'nobody@example.com', password: 'x' });
      expect((await attempt()).status).toBe(401);
      expect((await attempt()).status).toBe(401);
      const blocked = await attempt();
      expect(blocked.status).toBe(429);
      expect(apiErrorSchema.parse(blocked.body).code).toBe('RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });
});
