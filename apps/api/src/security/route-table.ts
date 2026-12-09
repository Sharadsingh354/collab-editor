/**
 * Every HTTP route the API exposes, with what an anonymous caller (no cookie, no body) must get.
 * This is the authorization checklist in executable form: route-inventory.test.ts fails if a route
 * exists in the code but not here, so adding an endpoint forces a decision about who may call it.
 */
export interface RouteSpec {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** As mounted, with :params. */
  path: string;
  /** Status for an anonymous request. 401 for everything that needs a session. */
  anonymous: number;
}

const needsSession = (method: RouteSpec['method'], path: string): RouteSpec => ({
  method,
  path,
  anonymous: 401,
});

export const ROUTES: readonly RouteSpec[] = [
  // Public by design.
  { method: 'GET', path: '/api/health', anonymous: 200 },
  { method: 'POST', path: '/api/auth/register', anonymous: 400 }, // validates the body
  { method: 'POST', path: '/api/auth/login', anonymous: 400 },
  { method: 'POST', path: '/api/auth/refresh', anonymous: 401 }, // needs the refresh cookie
  { method: 'POST', path: '/api/auth/logout', anonymous: 204 }, // safe to call when signed out

  needsSession('GET', '/api/auth/me'),
  needsSession('PATCH', '/api/auth/me'),

  needsSession('POST', '/api/documents'),
  needsSession('GET', '/api/documents'),
  needsSession('GET', '/api/documents/:documentId'),
  needsSession('PATCH', '/api/documents/:documentId'),
  needsSession('DELETE', '/api/documents/:documentId'),

  needsSession('POST', '/api/documents/:documentId/ticket'),

  needsSession('POST', '/api/documents/:documentId/share'),
  needsSession('GET', '/api/documents/:documentId/permissions'),
  needsSession('PATCH', '/api/documents/:documentId/permissions/:userId'),
  needsSession('DELETE', '/api/documents/:documentId/permissions/:userId'),
  needsSession('PUT', '/api/documents/:documentId/link'),
  needsSession('DELETE', '/api/documents/:documentId/link'),
  needsSession('POST', '/api/links/:token/accept'),

  needsSession('GET', '/api/documents/:documentId/versions'),
  needsSession('GET', '/api/documents/:documentId/versions/:versionId'),
  needsSession('POST', '/api/documents/:documentId/versions/:versionId/restore'),

  needsSession('POST', '/api/uploads/image'),
];

export const routeKey = (route: Pick<RouteSpec, 'method' | 'path'>) =>
  `${route.method} ${route.path}`;
