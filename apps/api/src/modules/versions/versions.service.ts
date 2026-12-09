import type { VersionDetailResponse, VersionSummary } from '@collab/shared';
import { isUuid } from '@/lib/ids';
import { AppError } from '@/middleware/error-handler';
import type { CollaborationServer } from '@/modules/collaboration/server';
import type { PermissionService } from '@/modules/permissions/permissions.service';
import type { VersionListRow, VersionsRepository } from './versions.repository';

const HISTORY_LIMIT = 100;

export interface VersionsService {
  list(userId: string, documentId: string): Promise<VersionSummary[]>;
  get(userId: string, documentId: string, versionId: string): Promise<VersionDetailResponse>;
  restore(userId: string, documentId: string, versionId: string): Promise<VersionSummary>;
}

export interface VersionsServiceDeps {
  repository: VersionsRepository;
  permissions: PermissionService;
  restoreDocument: CollaborationServer['restore'];
}

const versionNotFound = () => new AppError(404, 'NOT_FOUND', 'Version not found.');

export function toVersionSummary(row: VersionListRow): VersionSummary {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    reason: row.reason,
    author: row.authorId ? { id: row.authorId, displayName: row.authorName ?? 'Unknown' } : null,
    restoredFromId: row.restoredFrom,
  };
}

export function createVersionsService({
  repository,
  permissions,
  restoreDocument,
}: VersionsServiceDeps): VersionsService {
  return {
    async list(userId, documentId) {
      // Anyone who can open the document can see its history.
      await permissions.authorize(userId, documentId, 'viewVersions');
      return (await repository.list(documentId, HISTORY_LIMIT)).map(toVersionSummary);
    },

    async get(userId, documentId, versionId) {
      await permissions.authorize(userId, documentId, 'viewVersions');
      if (!isUuid(versionId)) throw versionNotFound();

      // Looked up by document as well as id, so a version of another document is "not found".
      const found = await repository.findWithSnapshot(documentId, versionId);
      if (!found) throw versionNotFound();
      return {
        version: toVersionSummary(found.row),
        snapshot: Buffer.from(found.snapshot).toString('base64'),
      };
    },

    async restore(userId, documentId, versionId) {
      await permissions.authorize(userId, documentId, 'restoreVersion');
      if (!isUuid(versionId)) throw versionNotFound();

      const found = await repository.findWithSnapshot(documentId, versionId);
      if (!found) throw versionNotFound();

      const { restoredVersionId } = await restoreDocument(documentId, {
        snapshot: found.snapshot,
        actorId: userId,
        sourceVersionId: versionId,
      });
      const restored = await repository.findSummary(documentId, restoredVersionId);
      if (!restored) throw new Error('the restored version was not found after being created');
      return toVersionSummary(restored);
    },
  };
}
