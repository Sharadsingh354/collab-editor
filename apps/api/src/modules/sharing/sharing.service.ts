import {
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_PERMISSIONS_CHANGED,
  type DocumentSummary,
  type PermissionEntry,
  type PermissionsResponse,
  type ShareLink,
  type ShareableRole,
} from '@collab/shared';
import type { Database } from '@/db/client';
import type { ShareLinkRow } from '@/db/schema';
import { isUuid } from '@/lib/ids';
import { AppError } from '@/middleware/error-handler';
import { toDocumentSummary } from '@/modules/documents/documents.service';
import type { PermissionService } from '@/modules/permissions/permissions.service';
import { createUsersRepository } from '@/modules/users/users.repository';
import { createLinkToken, parseLinkToken } from './link-tokens';
import { createSharingRepository } from './sharing.repository';

export interface SharingService {
  list(actorId: string, documentId: string): Promise<PermissionsResponse>;
  share(
    actorId: string,
    documentId: string,
    input: { email: string; role: ShareableRole },
  ): Promise<PermissionEntry>;
  changeRole(
    actorId: string,
    documentId: string,
    targetUserId: string,
    role: ShareableRole,
  ): Promise<PermissionEntry>;
  remove(actorId: string, documentId: string, targetUserId: string): Promise<void>;
  setLink(actorId: string, documentId: string, role: ShareableRole): Promise<ShareLink>;
  disableLink(actorId: string, documentId: string): Promise<void>;
  acceptLink(userId: string, token: string): Promise<DocumentSummary>;
}

export interface SharingServiceDeps {
  db: Database;
  permissions: PermissionService;
  /** Signs share-link tokens. */
  linkSecret: string;
  /** Where the web app lives, to build absolute share URLs. */
  webOrigin: string;
  /** Ends a user's live editing sessions; `code` tells their browser why. */
  disconnect: (documentId: string, userId: string, code: number) => Promise<void>;
  now?: () => Date;
}

const linkInvalid = () =>
  new AppError(404, 'NOT_FOUND', 'This link is not valid anymore. Ask the owner for a new one.');

const noSuchPerson = () => new AppError(404, 'NOT_FOUND', 'That person does not have access.');

const fieldError = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
    fields: { [field]: message },
  });

export function createSharingService({
  db,
  permissions,
  linkSecret,
  webOrigin,
  disconnect,
  now = () => new Date(),
}: SharingServiceDeps): SharingService {
  const repository = createSharingRepository(db);
  const users = createUsersRepository(db);

  const linkOf = (link: ShareLinkRow): ShareLink => ({
    url: `${webOrigin}/share/${createLinkToken(link.id, linkSecret)}`,
    role: link.role as ShareableRole,
  });

  async function entryFor(documentId: string, userId: string): Promise<PermissionEntry> {
    const entry = (await repository.listPermissions(documentId)).find(
      (row) => row.user.id === userId,
    );
    if (!entry) throw noSuchPerson();
    return entry;
  }

  return {
    async list(actorId, documentId) {
      await permissions.authorize(actorId, documentId, 'managePermissions');
      const [people, link] = await Promise.all([
        repository.listPermissions(documentId),
        repository.findActiveLink(documentId),
      ]);
      return { permissions: people, link: link ? linkOf(link) : null };
    },

    async share(actorId, documentId, { email, role }) {
      await permissions.authorize(actorId, documentId, 'share');

      const target = await users.findByEmail(email);
      if (!target) throw fieldError('email', 'No account uses this email address.');

      const current = await repository.findRole(documentId, target.id);
      if (current === 'owner') throw fieldError('email', 'This person already owns the document.');

      await repository.setRole(documentId, target.id, role, actorId);
      // Someone already in the document with a different role must pick up the new one.
      if (current && current !== role) {
        await disconnect(documentId, target.id, WS_CLOSE_PERMISSIONS_CHANGED);
      }
      return entryFor(documentId, target.id);
    },

    async changeRole(actorId, documentId, targetUserId, role) {
      await permissions.authorize(actorId, documentId, 'managePermissions');
      if (!isUuid(targetUserId)) throw noSuchPerson();

      const current = await repository.findRole(documentId, targetUserId);
      if (!current) throw noSuchPerson();
      if (current === 'owner') {
        throw new AppError(400, 'BAD_REQUEST', "The owner's access cannot be changed.");
      }

      if (current !== role) {
        await repository.setRole(documentId, targetUserId, role, actorId);
        await disconnect(documentId, targetUserId, WS_CLOSE_PERMISSIONS_CHANGED);
      }
      return entryFor(documentId, targetUserId);
    },

    async remove(actorId, documentId, targetUserId) {
      await permissions.authorize(actorId, documentId, 'managePermissions');
      if (!isUuid(targetUserId)) throw noSuchPerson();

      const current = await repository.findRole(documentId, targetUserId);
      if (current === 'owner') {
        throw new AppError(400, 'BAD_REQUEST', "The owner's access cannot be removed.");
      }
      if (!(await repository.remove(documentId, targetUserId))) throw noSuchPerson();

      // Revocation is immediate: their open sockets are closed, not left to expire.
      await disconnect(documentId, targetUserId, WS_CLOSE_FORBIDDEN);
    },

    async setLink(actorId, documentId, role) {
      await permissions.authorize(actorId, documentId, 'share');

      return db.transaction(async (tx) => {
        const repo = createSharingRepository(tx);
        const active = await repo.findActiveLink(documentId);
        if (active && active.role === role) return linkOf(active);

        // A different role means a different link: the old URL stops working.
        await repo.disableActiveLink(documentId, now());
        return linkOf(await repo.createLink({ documentId, role, createdBy: actorId }));
      });
    },

    async disableLink(actorId, documentId) {
      await permissions.authorize(actorId, documentId, 'share');
      await repository.disableActiveLink(documentId, now());
      // People who already joined through the link keep their access; only the URL stops working.
    },

    async acceptLink(userId, token) {
      const linkId = parseLinkToken(token, linkSecret);
      if (!linkId) throw linkInvalid();
      const link = await repository.findUsableLink(linkId);
      if (!link) throw linkInvalid();

      const before = await repository.findRole(link.documentId, userId);
      await repository.grantAtLeast(link.documentId, userId, link.role, link.createdBy ?? userId);
      const after = await repository.findRole(link.documentId, userId);
      if (before && before !== after) {
        await disconnect(link.documentId, userId, WS_CLOSE_PERMISSIONS_CHANGED);
      }

      return toDocumentSummary(await permissions.authorize(userId, link.documentId, 'read'));
    },
  };
}
