import { and, desc, eq, ilike, isNull, sql, type SQL } from 'drizzle-orm';
import type { Executor } from '@/db/client';
import { documentPermissions, documents, users, type DocumentRow } from '@/db/schema';
import type { DocumentAccess } from '@/modules/permissions/permissions.repository';

export interface ListCursor {
  updatedAt: Date;
  id: string;
}

export interface ListParams {
  query: string | undefined;
  limit: number;
  after: ListCursor | undefined;
}

export interface DocumentsRepository {
  create(values: {
    ownerId: string;
    title: string;
    createdAt: Date;
    updatedAt: Date;
  }): Promise<DocumentRow>;
  list(userId: string, params: ListParams): Promise<DocumentAccess[]>;
  rename(id: string, title: string, updatedAt: Date): Promise<DocumentRow | undefined>;
  softDelete(id: string, deletedAt: Date): Promise<boolean>;
}

/** Escapes LIKE wildcards so a search for "100%" matches the text, not everything. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function createDocumentsRepository(db: Executor): DocumentsRepository {
  return {
    async create(values) {
      const [row] = await db.insert(documents).values(values).returning();
      if (!row) throw new Error('insert into documents returned no row');
      return row;
    },

    async list(userId, { query, limit, after }) {
      const conditions: SQL[] = [
        eq(documentPermissions.userId, userId),
        isNull(documents.deletedAt),
      ];
      if (query) {
        conditions.push(ilike(documents.title, `%${escapeLike(query)}%`));
      }
      if (after) {
        // Keyset pagination: stable even when documents are created or edited between pages.
        conditions.push(
          sql`(${documents.updatedAt}, ${documents.id}) < (${after.updatedAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
        );
      }

      return db
        .select({
          document: documents,
          role: documentPermissions.role,
          ownerName: users.displayName,
        })
        .from(documentPermissions)
        .innerJoin(documents, eq(documents.id, documentPermissions.documentId))
        .innerJoin(users, eq(users.id, documents.ownerId))
        .where(and(...conditions))
        .orderBy(desc(documents.updatedAt), desc(documents.id))
        .limit(limit);
    },

    async rename(id, title, updatedAt) {
      const [row] = await db
        .update(documents)
        .set({ title, updatedAt })
        .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
        .returning();
      return row;
    },

    async softDelete(id, deletedAt) {
      const rows = await db
        .update(documents)
        .set({ deletedAt })
        .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
        .returning({ id: documents.id });
      return rows.length > 0;
    },
  };
}
