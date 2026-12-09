import { and, eq, isNull } from 'drizzle-orm';
import type { Role } from '@collab/shared';
import type { Executor } from '@/db/client';
import {
  documentPermissions,
  documents,
  users,
  type DocumentRow,
  type NewDocumentPermissionRow,
} from '@/db/schema';

/** A document together with what one user may do with it. */
export interface DocumentAccess {
  document: DocumentRow;
  role: Role;
  ownerName: string;
}

export interface PermissionsRepository {
  /** The user's access to a live (not deleted) document, or undefined if they have none. */
  findAccess(userId: string, documentId: string): Promise<DocumentAccess | undefined>;
  insert(values: NewDocumentPermissionRow): Promise<void>;
}

export function createPermissionsRepository(db: Executor): PermissionsRepository {
  return {
    async findAccess(userId, documentId) {
      const [row] = await db
        .select({
          document: documents,
          role: documentPermissions.role,
          ownerName: users.displayName,
        })
        .from(documentPermissions)
        .innerJoin(documents, eq(documents.id, documentPermissions.documentId))
        .innerJoin(users, eq(users.id, documents.ownerId))
        .where(
          and(
            eq(documentPermissions.documentId, documentId),
            eq(documentPermissions.userId, userId),
            isNull(documents.deletedAt),
          ),
        )
        .limit(1);
      return row;
    },

    async insert(values) {
      await db.insert(documentPermissions).values(values);
    },
  };
}
