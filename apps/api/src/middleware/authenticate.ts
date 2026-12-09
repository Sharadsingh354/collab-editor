import type { RequestHandler, Response } from 'express';
import { AppError } from '@/middleware/error-handler';
import { ACCESS_COOKIE } from '@/modules/auth/cookies';
import type { TokenService } from '@/modules/auth/tokens';

/** Rejects the request unless it carries a valid access-token cookie; sets res.locals.userId. */
export function requireAuth(tokens: TokenService): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[ACCESS_COOKIE];
    const userId = typeof token === 'string' ? await tokens.verifyAccessToken(token) : undefined;
    if (!userId) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.'));
      return;
    }
    res.locals.userId = userId;
    next();
  };
}

/** The signed-in user's id. Only valid in handlers that run after `requireAuth`. */
export function currentUserId(res: Response): string {
  const userId = res.locals.userId;
  if (!userId) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  return userId;
}
