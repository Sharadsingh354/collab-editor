import type { RequestHandler } from 'express';
import { AppError } from '@/middleware/error-handler';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cookie auth needs a CSRF defence. SameSite=Lax already blocks cross-site POSTs; this also rejects
 * state-changing requests whose Origin header names another site. Requests with no Origin header
 * (curl, server-to-server, tests) are allowed because browsers always send it on cross-origin POSTs.
 */
export function requireSameOrigin(allowedOrigin: string): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('origin');
    if (!SAFE_METHODS.has(req.method) && origin && origin !== allowedOrigin) {
      next(new AppError(403, 'FORBIDDEN', 'This request came from an origin that is not allowed.'));
      return;
    }
    next();
  };
}
