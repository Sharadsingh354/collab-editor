import { describe, expect, it } from 'vitest';
import { ApiRequestError, apiRequest } from './api-client';

type Handler = (path: string) => Response | Promise<Response>;

function scriptedFetch(handler: Handler) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string) => {
    calls.push(input);
    return handler(input);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const parser = { parse: (data: unknown) => data as { value: number } };

describe('apiRequest', () => {
  it('returns the parsed body on success', async () => {
    const { fetchImpl } = scriptedFetch(() => json({ value: 7 }));
    const result = await apiRequest('/api/thing', { parser, fetchImpl });
    expect(result.value).toBe(7);
  });

  it('returns undefined for 204 responses', async () => {
    const { fetchImpl } = scriptedFetch(() => new Response(null, { status: 204 }));
    expect(await apiRequest('/api/auth/logout', { method: 'POST', fetchImpl })).toBeUndefined();
  });

  it('refreshes the session on 401 and retries once', async () => {
    let refreshed = false;
    const { fetchImpl, calls } = scriptedFetch((path) => {
      if (path === '/api/auth/refresh') {
        refreshed = true;
        return json({});
      }
      return refreshed ? json({ value: 1 }) : json({ code: 'UNAUTHENTICATED', message: 'No' }, 401);
    });

    const result = await apiRequest('/api/thing', { parser, fetchImpl });
    expect(result.value).toBe(1);
    expect(calls).toEqual(['/api/thing', '/api/auth/refresh', '/api/thing']);
  });

  it('gives up with the original 401 when the refresh fails', async () => {
    const { fetchImpl, calls } = scriptedFetch((path) =>
      path === '/api/auth/refresh'
        ? json({ code: 'UNAUTHENTICATED', message: 'Ended' }, 401)
        : json({ code: 'UNAUTHENTICATED', message: 'No' }, 401),
    );

    await expect(apiRequest('/api/thing', { fetchImpl })).rejects.toThrow();
    expect(calls).toEqual(['/api/thing', '/api/auth/refresh']);
  });

  it('shares one refresh between simultaneous failing requests', async () => {
    let refreshed = false;
    const { fetchImpl, calls } = scriptedFetch((path) => {
      if (path === '/api/auth/refresh') {
        refreshed = true;
        return json({});
      }
      return refreshed ? json({ value: 2 }) : json({ code: 'UNAUTHENTICATED', message: 'No' }, 401);
    });

    const [a, b] = await Promise.all([
      apiRequest('/api/a', { parser, fetchImpl }),
      apiRequest('/api/b', { parser, fetchImpl }),
    ]);
    expect(a.value).toBe(2);
    expect(b.value).toBe(2);
    expect(calls.filter((path) => path === '/api/auth/refresh').length).toBe(1);
  });

  it('does not try to refresh when sign-in itself returns 401', async () => {
    const { fetchImpl, calls } = scriptedFetch(() =>
      json({ code: 'UNAUTHENTICATED', message: 'Email or password is incorrect.' }, 401),
    );
    await expect(
      apiRequest('/api/auth/login', { method: 'POST', body: {}, fetchImpl }),
    ).rejects.toThrow('Email or password is incorrect.');
    expect(calls).toEqual(['/api/auth/login']);
  });

  it('exposes field errors from validation failures', async () => {
    const { fetchImpl } = scriptedFetch(() =>
      json(
        {
          code: 'VALIDATION_FAILED',
          message: 'Check the highlighted fields.',
          details: { fields: { email: 'Enter a valid email address.' } },
        },
        400,
      ),
    );

    let caught: unknown;
    try {
      await apiRequest('/api/auth/register', { method: 'POST', body: {}, fetchImpl });
    } catch (err) {
      caught = err;
    }
    expect(caught instanceof ApiRequestError).toBe(true);
    const error = caught as ApiRequestError;
    expect(error.status).toBe(400);
    expect(error.fields).toEqual({ email: 'Enter a valid email address.' });
  });

  it('reports an unreachable server as a network error', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    let caught: unknown;
    try {
      await apiRequest('/api/thing', { fetchImpl });
    } catch (err) {
      caught = err;
    }
    expect((caught as ApiRequestError).code).toBe('NETWORK');
    expect((caught as ApiRequestError).status).toBe(0);
  });
});

describe('apiRequest with FormData', () => {
  it('sends the form as-is, without forcing a JSON content type', async () => {
    let seen: RequestInit | undefined;
    const fetchImpl = (async (_path: string, init?: RequestInit) => {
      seen = init;
      return json({ value: 1 });
    }) as unknown as typeof fetch;

    const form = new FormData();
    form.append('file', new Blob(['x'], { type: 'image/png' }), 'a.png');
    await apiRequest('/api/uploads/image', { method: 'POST', body: form, parser, fetchImpl });

    expect(seen?.body === form).toBe(true);
    expect(seen?.headers).toBeUndefined();
  });

  it('still sends JSON bodies with a JSON content type', async () => {
    let seen: RequestInit | undefined;
    const fetchImpl = (async (_path: string, init?: RequestInit) => {
      seen = init;
      return json({ value: 1 });
    }) as unknown as typeof fetch;

    await apiRequest('/api/thing', { method: 'POST', body: { a: 1 }, parser, fetchImpl });
    expect(seen?.body).toBe('{"a":1}');
    expect(seen?.headers).toEqual({ 'Content-Type': 'application/json' });
  });
});
