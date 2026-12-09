import { Router, type RequestHandler } from 'express';
import { currentUserId, requireAuth } from '@/middleware/authenticate';
import type { TokenService } from '@/modules/auth/tokens';
import type { PermissionService } from '@/modules/permissions/permissions.service';
import type { TicketStore } from './ticket-store';

export interface CollaborationRouterDeps {
  tokens: TokenService;
  permissions: PermissionService;
  tickets: TicketStore;
  limiter: RequestHandler;
}

/** Mounted under /api/documents. Issues the short-lived ticket a browser needs to open a socket. */
export function createCollaborationRouter({
  tokens,
  permissions,
  tickets,
  limiter,
}: CollaborationRouterDeps): Router {
  const router = Router();

  router.post('/:documentId/ticket', requireAuth(tokens), limiter, async (req, res) => {
    const userId = currentUserId(res);
    const { documentId } = req.params;

    // Having no access, or the document not existing, both answer 404 here.
    await permissions.authorize(userId, documentId as string, 'read');

    const docId = documentId as string;
    const issued = await tickets.issue({ userId, documentId:docId });
    res.set('Cache-Control', 'no-store').json(issued);
  });

  return router;
}
