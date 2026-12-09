import { and, asc, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Collaborator, Role } from '@collab/shared';
import type { Executor } from '@/db/client';
import {
  documentPermissions,
  documents,
  documentShareLinks,
  users,
  type ShareLinkRow,
} from '@/db/schema';

export interface PermissionRow {
  user: Collaborator;
  role: Role;
}

export interface ActiveLink {
  link: ShareLinkRow;
}

export interface SharingRepository {
  listPermissions(documentId: string): Promise<PermissionRow[]>;
  findRole(documentId: string, userId: string): Promise<Role | undefined>;
  /** Sets someone's role exactly, adding them if needed. Never touches the owner's row. */
  setRole(documentId: string, userId: string, role: Role, grantedBy: string): Promise<void>;
  /**
   * Adds someone, or raises their role, but never lowers it and never touches the owner: following
   * a viewer link must not demote an editor.
   */
  grantAtLeast(documentId: string, userId: string, role: Role, grantedBy: string): Promise<void>;
  /** Removes someone's access. The owner cannot be removed. Returns whether a row was deleted. */
  remove(documentId: string, userId: string): Promise<boolean>;

  findActiveLink(documentId: string): Promise<ShareLinkRow | undefined>;
  /** A link that is on, for a document that still exists. */
  findUsableLink(linkId: string): Promise<ShareLinkRow | undefined>;
  createLink(values: { documentId: string; role: Role; createdBy: string }): Promise<ShareLinkRow>;
  disableActiveLink(documentId: string, at: Date): Promise<void>;
}

export function createSharingRepository(db: Executor): SharingRepository {
  return {
    async listPermissions(documentId) {
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          role: documentPermissions.role,
        })
        .from(documentPermissions)
        .innerJoin(users, eq(users.id, documentPermissions.userId))
        .where(eq(documentPermissions.documentId, documentId))
        // Enum order is owner, editor, viewer, so the owner comes first, then by name.
        .orderBy(asc(documentPermissions.role), asc(users.displayName));

      return rows.map(({ role, ...user }) => ({ user, role }));
    },

    async findRole(documentId, userId) {
      const [row] = await db
        .select({ role: documentPermissions.role })
        .from(documentPermissions)
        .where(
          and(
            eq(documentPermissions.documentId, documentId),
            eq(documentPermissions.userId, userId),
          ),
        )
        .limit(1);
      return row?.role;
    },

    async setRole(documentId, userId, role, grantedBy) {
      await db
        .insert(documentPermissions)
        .values({ documentId, userId, role, grantedBy })
        .onConflictDoUpdate({
          target: [documentPermissions.documentId, documentPermissions.userId],
          set: { role },
          // Defence in depth: even if a caller forgot to check, the owner's row cannot change.
          setWhere: ne(documentPermissions.role, 'owner'),
        });
    },

    async grantAtLeast(documentId, userId, role, grantedBy) {
      await db
        .insert(documentPermissions)
        .values({ documentId, userId, role, grantedBy })
        .onConflictDoUpdate({
          target: [documentPermissions.documentId, documentPermissions.userId],
          set: { role },
          // The role enum is declared owner, editor, viewer, so a smaller value means more access.
          // Update only when the new role is strictly more powerful than the current one; that
          // also leaves an owner untouched, because nothing is more powerful than owner.
          setWhere: sql`excluded.role < ${documentPermissions.role}`,
        });
    },

    async remove(documentId, userId) {
      const rows = await db
        .delete(documentPermissions)
        .where(
          and(
            eq(documentPermissions.documentId, documentId),
            eq(documentPermissions.userId, userId),
            ne(documentPermissions.role, 'owner'),
          ),
        )
        .returning({ id: documentPermissions.id });
      return rows.length > 0;
    },

    async findActiveLink(documentId) {
      const [row] = await db
        .select()
        .from(documentShareLinks)
        .where(
          and(eq(documentShareLinks.documentId, documentId), isNull(documentShareLinks.disabledAt)),
        )
        .orderBy(desc(documentShareLinks.createdAt))
        .limit(1);
      return row;
    },

    async findUsableLink(linkId) {
      const [row] = await db
        .select({ link: documentShareLinks })
        .from(documentShareLinks)
        .innerJoin(documents, eq(documents.id, documentShareLinks.documentId))
        .where(
          and(
            eq(documentShareLinks.id, linkId),
            isNull(documentShareLinks.disabledAt),
            isNull(documents.deletedAt),
          ),
        )
        .limit(1);
      return row?.link;
    },

    async createLink(values) {
      const [row] = await db.insert(documentShareLinks).values(values).returning();
      if (!row) throw new Error('insert into document_share_links returned no row');
      return row;
    },

    async disableActiveLink(documentId, at) {
      await db
        .update(documentShareLinks)
        .set({ disabledAt: at })
        .where(
          and(eq(documentShareLinks.documentId, documentId), isNull(documentShareLinks.disabledAt)),
        );
    },
  };
}
