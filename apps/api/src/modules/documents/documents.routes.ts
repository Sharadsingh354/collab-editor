import { Router } from 'express';
import {
  createDocumentSchema,
  listDocumentsQuerySchema,
  renameDocumentSchema,
  type CreateDocumentInput,
  type RenameDocumentInput,
} from '@collab/shared';
import { currentUserId, requireAuth } from '@/middleware/authenticate';
import { parseOrThrow, validateBody } from '@/middleware/validate';
import type { TokenService } from '@/modules/auth/tokens';
import type { DocumentsService } from './documents.service';

export interface DocumentsRouterDeps {
  service: DocumentsService;
  tokens: TokenService;
}

export function createDocumentsRouter({ service, tokens }: DocumentsRouterDeps): Router {
  const router = Router();

  router.use(requireAuth(tokens));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/', validateBody(createDocumentSchema), async (req, res) => {
    const document = await service.create(currentUserId(res), req.body as CreateDocumentInput);
    res.status(201).json({ document });
  });

  router.get('/', async (req, res) => {
    const query = parseOrThrow(listDocumentsQuerySchema, req.query);
    res.json(await service.list(currentUserId(res), query));
  });

  router.get('/:documentId', async (req, res) => {
    res.json({ document: await service.get(currentUserId(res), req.params.documentId) });
  });

  router.patch('/:documentId', validateBody(renameDocumentSchema), async (req, res) => {
    const { title } = req.body as RenameDocumentInput;
    const document = await service.rename(currentUserId(res), req.params.documentId as string, title);
    res.json({ document });
  });

  router.delete('/:documentId', async (req, res) => {
    await service.remove(currentUserId(res), req.params.documentId);
    res.status(204).end();
  });

  return router;
}
