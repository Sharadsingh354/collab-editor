import { describe, expect, it } from 'vitest';
import { fetchHealth } from './api';

function fakeFetch(body: BodyInit, status = 200): typeof fetch {
  return (async () => new Response(body, { status })) as unknown as typeof fetch;
}

const ok = { status: 'ok', checks: { postgres: 'up', redis: 'up' }, uptimeSeconds: 12 };
const degraded = {
  status: 'degraded',
  checks: { postgres: 'up', redis: 'down' },
  uptimeSeconds: 12,
};

describe('fetchHealth', () => {
  it('parses a healthy response', async () => {
    const health = await fetchHealth(fakeFetch(JSON.stringify(ok)));
    expect(health.status).toBe('ok');
  });

  it('accepts a degraded 503 response', async () => {
    const health = await fetchHealth(fakeFetch(JSON.stringify(degraded), 503));
    expect(health.status).toBe('degraded');
    expect(health.checks.redis).toBe('down');
  });

  it('rejects a body with the wrong shape', async () => {
    await expect(fetchHealth(fakeFetch(JSON.stringify({ status: 'fine' })))).rejects.toThrow();
  });

  it('rejects a response that is not JSON, such as a proxy error page', async () => {
    await expect(fetchHealth(fakeFetch('<html>Bad gateway</html>', 502))).rejects.toThrow();
  });
});
