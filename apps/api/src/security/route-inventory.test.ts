import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ROUTES, routeKey } from './route-table';
import { discoverRoutes } from './route-inventory';

const modulesDir = fileURLToPath(new URL('../modules', import.meta.url));

describe('route inventory', () => {
  const discovered = discoverRoutes(modulesDir);
  const documented = ROUTES.map(routeKey).sort();

  it('lists every route in the code in the security table', () => {
    const missing = discovered.filter((key) => !documented.includes(key));
    expect(missing).toEqual([]);
  });

  it('has no entries for routes that no longer exist', () => {
    const stale = documented.filter((key) => !discovered.includes(key));
    expect(stale).toEqual([]);
  });

  it('lists each route once', () => {
    expect(new Set(documented).size).toBe(documented.length);
    expect(new Set(discovered).size).toBe(discovered.length);
  });

  it('finds a plausible number of routes (guards against the scan silently matching nothing)', () => {
    expect(discovered.length >= 20).toBe(true);
  });

  it('only exposes the intended public routes', () => {
    const open = ROUTES.filter((route) => route.anonymous !== 401).map(routeKey);
    expect(open).toEqual([
      'GET /api/health',
      'POST /api/auth/register',
      'POST /api/auth/login',
      'POST /api/auth/logout',
    ]);
  });
});
