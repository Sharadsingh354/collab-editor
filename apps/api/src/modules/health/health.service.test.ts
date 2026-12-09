import { describe, expect, it } from 'vitest';
import { getHealth, type HealthChecks } from './health.service';

const up = () => Promise.resolve('ok');

describe('getHealth', () => {
  it('reports ok when every dependency responds', async () => {
    const health = await getHealth({ postgres: up, redis: up });
    expect(health.status).toBe('ok');
    expect(health.checks).toEqual({ postgres: 'up', redis: 'up' });
  });

  it('reports degraded and names the failing service', async () => {
    const failures: string[] = [];
    const checks: HealthChecks = {
      postgres: up,
      redis: () => Promise.reject(new Error('connection refused')),
    };
    const health = await getHealth(checks, { onFailure: (service) => failures.push(service) });
    expect(health.status).toBe('degraded');
    expect(health.checks).toEqual({ postgres: 'up', redis: 'down' });
    expect(failures).toEqual(['redis']);
  });

  it('treats a check that never answers as down', async () => {
    const checks: HealthChecks = { postgres: () => new Promise(() => {}), redis: up };
    const health = await getHealth(checks, { timeoutMs: 20 });
    expect(health.status).toBe('degraded');
    expect(health.checks.postgres).toBe('down');
  });

  it('treats a check that throws synchronously as down', async () => {
    const checks: HealthChecks = {
      postgres: up,
      redis: () => {
        throw new Error('boom');
      },
    };
    const health = await getHealth(checks);
    expect(health.checks.redis).toBe('down');
  });
});
