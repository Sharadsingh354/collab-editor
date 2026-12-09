import { Router, type RequestHandler } from 'express';
import {
  changeRoleSchema,
  setLinkSchema,
  shareDocumentSchema,
  type ChangeRoleInput,
  type SetLinkInput,
  type ShareDocumentInput,
} from '@collab/shared';
import { currentUserId, requireAuth } from '@/middleware/authenticate';
import { validateBody } from '@/middleware/validate';
import type { TokenService } from '@/modules/auth/tokens';
import type { SharingService } from './sharing.service';

export interface SharingRouterDeps {
  service: SharingService;
  tokens: TokenService;
}

const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

/** Mounted under /api/documents: who has access to a document, and its invite link. */
export function createSharingRouter({ service, tokens }: SharingRouterDeps): Router {
  const router = Router();
  router.use(requireAuth(tokens), noStore);

  router.post('/:documentId/share', validateBody(shareDocumentSchema), async (req, res) => {
    const permission = await service.share(
      currentUserId(res),
      req.params.documentId as string,
      req.body as ShareDocumentInput,
    );
    res.status(201).json({ permission });
  });

  router.get('/:documentId/permissions', async (req, res) => {
    res.json(await service.list(currentUserId(res), req.params.documentId));
  });

  router.patch(
    '/:documentId/permissions/:userId',
    validateBody(changeRoleSchema),
    async (req, res) => {
      const permission = await service.changeRole(
        currentUserId(res),
        req.params.documentId as string,
        req.params.userId as string,
        (req.body as ChangeRoleInput).role,
      );
      res.json({ permission });
    },
  );

  router.delete('/:documentId/permissions/:userId', async (req, res) => {
    await service.remove(currentUserId(res), req.params.documentId, req.params.userId);
    res.status(204).end();
  });

  router.put('/:documentId/link', validateBody(setLinkSchema), async (req, res) => {
    const link = await service.setLink(
      currentUserId(res),
      req.params.documentId as string,
      (req.body as SetLinkInput).role,
    );
    res.json({ link });
  });

  router.delete('/:documentId/link', async (req, res) => {
    await service.disableLink(currentUserId(res), req.params.documentId);
    res.status(204).end();
  });

  return router;
}

export interface LinksRouterDeps extends SharingRouterDeps {
  limiter: RequestHandler;
}

/** Mounted under /api/links: following an invite link. */
export function createLinksRouter({ service, tokens, limiter }: LinksRouterDeps): Router {
  const router = Router();

  router.post('/:token/accept', requireAuth(tokens), limiter, noStore, async (req, res) => {
    res.json({ document: await service.acceptLink(currentUserId(res),
       req.params.token as string) });
  });

  return router;
}
