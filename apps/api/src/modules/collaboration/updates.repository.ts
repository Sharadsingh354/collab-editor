import { asc, and, eq, inArray, isNull, sql } from 'drizzle-orm';
import * as Y from 'yjs';
import type { Database } from '@/db/client';
import { documents, documentUpdates } from '@/db/schema';

export interface UpdatesRepository {
  /** Stores one update and marks the document as modified, in a single transaction. */
  append(documentId: string, update: Uint8Array, at: Date): Promise<void>;
  /** Every stored update for the document, oldest first. */
  loadAll(documentId: string): Promise<{ updates: Uint8Array[]; rowCount: number }>;
  /** Replaces all of a document's rows with one row holding the same content. */
  compact(documentId: string): Promise<{ folded: number }>;
}

export function createUpdatesRepository(db: Database): UpdatesRepository {
  return {
    async append(documentId, update, at) {
      await db.transaction(async (tx) => {
        await tx.insert(documentUpdates).values({ documentId, update: Buffer.from(update) });
        // "Recently modified" on the dashboard means content edits, not just renames.
        await tx
          .update(documents)
          .set({ updatedAt: at })
          .where(and(eq(documents.id, documentId), isNull(documents.deletedAt)));
      });
    },

    async loadAll(documentId) {
      const rows = await db
        .select({ update: documentUpdates.update })
        .from(documentUpdates)
        .where(eq(documentUpdates.documentId, documentId))
        .orderBy(asc(documentUpdates.id));
      return { updates: rows.map((row) => row.update), rowCount: rows.length };
    },

    async compact(documentId) {
      return db.transaction(async (tx) => {
        // One compaction per document at a time, even across server instances.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${documentId}))`);

        const rows = await tx
          .select({ id: documentUpdates.id, update: documentUpdates.update })
          .from(documentUpdates)
          .where(eq(documentUpdates.documentId, documentId))
          .orderBy(asc(documentUpdates.id));
        if (rows.length < 2) return { folded: 0 };

        // Rebuild the document from these rows and store its full state as a single update. Only the
        // rows read here are removed, so a row another instance appends meanwhile is never lost.
        const doc = new Y.Doc();
        for (const row of rows) Y.applyUpdate(doc, row.update);
        const merged = Y.encodeStateAsUpdate(doc);
        doc.destroy();

        await tx.insert(documentUpdates).values({ documentId, update: Buffer.from(merged) });
        await tx.delete(documentUpdates).where(
          inArray(
            documentUpdates.id,
            rows.map((row) => row.id),
          ),
        );
        return { folded: rows.length };
      });
    },
  };
}
