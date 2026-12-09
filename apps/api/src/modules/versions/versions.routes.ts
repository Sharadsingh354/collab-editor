import { Router } from 'express';
import { currentUserId, requireAuth } from '@/middleware/authenticate';
import type { TokenService } from '@/modules/auth/tokens';
import type { VersionsService } from './versions.service';

export interface VersionsRouterDeps {
  service: VersionsService;
  tokens: TokenService;
}

/** Mounted under /api/documents. */
export function createVersionsRouter({ service, tokens }: VersionsRouterDeps): Router {
  const router = Router();
  router.use(requireAuth(tokens));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/:documentId/versions', async (req, res) => {
    res.json({ versions: await service.list(currentUserId(res), req.params.documentId) });
  });

  router.get('/:documentId/versions/:versionId', async (req, res) => {
    res.json(await service.get(currentUserId(res), req.params.documentId, req.params.versionId));
  });

  router.post('/:documentId/versions/:versionId/restore', async (req, res) => {
    const version = await service.restore(
      currentUserId(res),
      req.params.documentId,
      req.params.versionId,
    );
    res.json({ version });
  });

  return router;
}
