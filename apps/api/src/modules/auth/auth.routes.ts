import { Router, type RequestHandler } from 'express';
import {
  loginSchema,
  registerSchema,
  updateProfileSchema,
  type LoginInput,
  type RegisterInput,
  type UpdateProfileInput,
} from '@collab/shared';
import { currentUserId, requireAuth } from '@/middleware/authenticate';
import { AppError } from '@/middleware/error-handler';
import { validateBody } from '@/middleware/validate';
import type { AuthService } from './auth.service';
import { clearAuthCookies, REFRESH_COOKIE, setAuthCookies } from './cookies';
import type { TokenService } from './tokens';

export interface AuthRouterDeps {
  service: AuthService;
  tokens: TokenService;
  secureCookies: boolean;
  limits: { credentials: RequestHandler; refresh: RequestHandler };
}

export function createAuthRouter({
  service,
  tokens,
  secureCookies,
  limits,
}: AuthRouterDeps): Router {
  const router = Router();

  // Responses here carry session state; never let a browser or proxy cache them.
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/register', limits.credentials, validateBody(registerSchema), async (req, res) => {
    const { user, tokens: issued } = await service.register(req.body as RegisterInput);
    setAuthCookies(res, issued, secureCookies);
    res.status(201).json({ user });
  });

  router.post('/login', limits.credentials, validateBody(loginSchema), async (req, res) => {
    const { user, tokens: issued } = await service.login(req.body as LoginInput);
    setAuthCookies(res, issued, secureCookies);
    res.json({ user });
  });

  router.post('/refresh', limits.refresh, async (req, res) => {
    const presented: unknown = req.cookies?.[REFRESH_COOKIE];
    try {
      if (typeof presented !== 'string' || presented === '') {
        throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      }
      const { user, tokens: issued } = await service.refresh(presented);
      setAuthCookies(res, issued, secureCookies);
      res.json({ user });
    } catch (err) {
      // A failed refresh means the cookies are useless; remove them so the browser stops sending them.
      clearAuthCookies(res, secureCookies);
      throw err;
    }
  });

  router.post('/logout', async (req, res) => {
    const presented: unknown = req.cookies?.[REFRESH_COOKIE];
    await service.logout(typeof presented === 'string' ? presented : undefined);
    clearAuthCookies(res, secureCookies);
    res.status(204).end();
  });

  router.get('/me', requireAuth(tokens), async (_req, res) => {
    res.json({ user: await service.getUser(currentUserId(res)) });
  });

  router.patch('/me', requireAuth(tokens), validateBody(updateProfileSchema), async (req, res) => {
    const user = await service.updateProfile(currentUserId(res), req.body as UpdateProfileInput);
    res.json({ user });
  });

  return router;
}
