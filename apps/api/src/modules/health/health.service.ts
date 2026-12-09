import type { HealthResponse, ServiceState } from '@collab/shared';

export type HealthCheck = () => Promise<unknown>;

export interface HealthChecks {
  postgres: HealthCheck;
  redis: HealthCheck;
}

export interface HealthOptions {
  timeoutMs?: number;
  onFailure?: (service: keyof HealthChecks, error: unknown) => void;
}

const DEFAULT_TIMEOUT_MS = 2_000;

async function probe(
  service: keyof HealthChecks,
  check: HealthCheck,
  timeoutMs: number,
  onFailure: HealthOptions['onFailure'],
): Promise<ServiceState> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs);
  });

  try {
    // Promise.resolve().then(...) also turns a synchronous throw into a rejection.
    await Promise.race([Promise.resolve().then(check), timeout]);
    return 'up';
  } catch (error) {
    onFailure?.(service, error);
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

export async function getHealth(
  checks: HealthChecks,
  { timeoutMs = DEFAULT_TIMEOUT_MS, onFailure }: HealthOptions = {},
): Promise<HealthResponse> {
  const [postgres, redis] = await Promise.all([
    probe('postgres', checks.postgres, timeoutMs, onFailure),
    probe('redis', checks.redis, timeoutMs, onFailure),
  ]);

  return {
    status: postgres === 'up' && redis === 'up' ? 'ok' : 'degraded',
    checks: { postgres, redis },
    uptimeSeconds: Math.round(process.uptime()),
  };
}
