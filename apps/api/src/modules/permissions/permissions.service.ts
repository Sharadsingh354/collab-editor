import { can, type Capability } from '@collab/shared';
import type { Executor } from '@/db/client';
import { isUuid } from '@/lib/ids';
import { AppError } from '@/middleware/error-handler';
import { createPermissionsRepository, type DocumentAccess } from './permissions.repository';

export const documentNotFound = () => new AppError(404, 'NOT_FOUND', 'Document not found.');
const forbidden = () =>
  new AppError(403, 'FORBIDDEN', 'You do not have permission to do that with this document.');

export interface PermissionService {
  /**
   * The single gate every document operation passes through (REST now, WebSocket later).
   * - No access, a deleted document, or a malformed id: 404, so existence is never revealed.
   * - Access without the needed capability: 403.
   */
  authorize(userId: string, documentId: string, capability: Capability): Promise<DocumentAccess>;
}

export function createPermissionService(db: Executor): PermissionService {
  const repository = createPermissionsRepository(db);

  return {
    async authorize(userId, documentId, capability) {
      if (!isUuid(documentId)) throw documentNotFound();

      const access = await repository.findAccess(userId, documentId);
      if (!access) throw documentNotFound();
      if (!can(access.role, capability)) throw forbidden();
      return access;
    },
  };
}
