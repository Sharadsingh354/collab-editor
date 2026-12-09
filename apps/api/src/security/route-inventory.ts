import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Where each routes file is mounted (see createApp). Unknown files fail loudly. */
function prefixFor(file: string, text: string, matchIndex: number): string {
  switch (file) {
    case 'auth.routes.ts':
      return '/api/auth';
    case 'documents.routes.ts':
    case 'collaboration.routes.ts':
    case 'versions.routes.ts':
      return '/api/documents';
    case 'uploads.routes.ts':
      return '/api/uploads';
    case 'health.routes.ts':
      return '/api/health';
    case 'sharing.routes.ts':
      // Two routers live in this file: documents' sharing routes first, then the /api/links ones.
      return matchIndex > text.indexOf('export function createLinksRouter')
        ? '/api/links'
        : '/api/documents';
    default:
      throw new Error(
        `No mount prefix known for ${file}. Add it to route-inventory.ts and ROUTES.`,
      );
  }
}

function routeFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) found.push(...routeFiles(path));
    else if (entry.endsWith('.routes.ts')) found.push(path);
  }
  return found;
}

const ROUTE_CALL = /router\.(get|post|put|patch|delete)\(\s*['"]([^'"]*)['"]/g;

/** Reads the source and lists every `router.<method>('<path>', ...)` as "METHOD /full/path". */
export function discoverRoutes(modulesDir: string): string[] {
  const keys: string[] = [];
  for (const path of routeFiles(modulesDir)) {
    const file = path.split(/[\\/]/).pop() as string;
    const text = readFileSync(path, 'utf8');
    for (const match of text.matchAll(ROUTE_CALL)) {
      const [, method, subPath] = match;
      const prefix = prefixFor(file, text, match.index ?? 0);
      const full = subPath === '/' ? prefix : prefix + subPath;
      keys.push(`${(method as string).toUpperCase()} ${full}`);
    }
  }
  return keys.sort();
}
