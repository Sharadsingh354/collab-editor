import { and, desc, eq } from 'drizzle-orm';
import type { VersionReason } from '@collab/shared';
import type { Database } from '@/db/client';
import { documentVersions, users, type VersionRow } from '@/db/schema';

export interface VersionListRow {
  id: string;
  createdAt: Date;
  reason: VersionReason;
  restoredFrom: string | null;
  authorId: string | null;
  authorName: string | null;
}

export interface VersionsRepository {
  /** Stores an automatic snapshot, unless nothing changed since the latest version (then undefined). */
  createAuto(input: {
    documentId: string;
    snapshot: Uint8Array;
    createdBy: string | null;
    createdAt: Date;
  }): Promise<VersionRow | undefined>;

  /** Stores the "before" and "after" of a restore together, so there is never one without the other. */
  createRestorePair(input: {
    documentId: string;
    before: Uint8Array;
    after: Uint8Array;
    actorId: string;
    restoredFrom: string;
    createdAt: Date;
  }): Promise<{ before: VersionRow; restored: VersionRow }>;

  latestCreatedAt(documentId: string): Promise<Date | undefined>;
  list(documentId: string, limit: number): Promise<VersionListRow[]>;
  findSummary(documentId: string, versionId: string): Promise<VersionListRow | undefined>;
  /** A version with its snapshot, only if it belongs to the given document. */
  findWithSnapshot(
    documentId: string,
    versionId: string,
  ): Promise<{ row: VersionListRow; snapshot: Uint8Array } | undefined>;
}

const summaryColumns = {
  id: documentVersions.id,
  createdAt: documentVersions.createdAt,
  reason: documentVersions.reason,
  restoredFrom: documentVersions.restoredFrom,
  authorId: users.id,
  authorName: users.displayName,
};

export function createVersionsRepository(db: Database): VersionsRepository {
  const summaries = () =>
    db
      .select(summaryColumns)
      .from(documentVersions)
      .leftJoin(users, eq(users.id, documentVersions.createdBy));

  async function findSummary(documentId: string, versionId: string) {
    const [row] = await summaries()
      .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.id, versionId)))
      .limit(1);
    return row;
  }

  return {
    async createAuto({ documentId, snapshot, createdBy, createdAt }) {
      const [latest] = await db
        .select({ snapshot: documentVersions.snapshot })
        .from(documentVersions)
        .where(eq(documentVersions.documentId, documentId))
        .orderBy(desc(documentVersions.createdAt), desc(documentVersions.id))
        .limit(1);
      if (latest && Buffer.compare(latest.snapshot, Buffer.from(snapshot)) === 0) return undefined;

      const [row] = await db
        .insert(documentVersions)
        .values({
          documentId,
          snapshot: Buffer.from(snapshot),
          reason: 'auto',
          createdBy,
          createdAt,
        })
        .returning();
      return row;
    },

    async createRestorePair({ documentId, before, after, actorId, restoredFrom, createdAt }) {
      return db.transaction(async (tx) => {
        const [beforeRow] = await tx
          .insert(documentVersions)
          .values({
            documentId,
            snapshot: Buffer.from(before),
            reason: 'before_restore',
            createdBy: actorId,
            createdAt,
          })
          .returning();
        // One millisecond later, so the history always lists "restored" above "before restore".
        const [restoredRow] = await tx
          .insert(documentVersions)
          .values({
            documentId,
            snapshot: Buffer.from(after),
            reason: 'restored',
            createdBy: actorId,
            restoredFrom,
            createdAt: new Date(createdAt.getTime() + 1),
          })
          .returning();
        if (!beforeRow || !restoredRow)
          throw new Error('insert into document_versions returned no row');
        return { before: beforeRow, restored: restoredRow };
      });
    },

    async latestCreatedAt(documentId) {
      const [row] = await db
        .select({ createdAt: documentVersions.createdAt })
        .from(documentVersions)
        .where(eq(documentVersions.documentId, documentId))
        .orderBy(desc(documentVersions.createdAt), desc(documentVersions.id))
        .limit(1);
      return row?.createdAt;
    },

    async list(documentId, limit) {
      return summaries()
        .where(eq(documentVersions.documentId, documentId))
        .orderBy(desc(documentVersions.createdAt), desc(documentVersions.id))
        .limit(limit);
    },

    findSummary,

    async findWithSnapshot(documentId, versionId) {
      const [found] = await db
        .select({ snapshot: documentVersions.snapshot })
        .from(documentVersions)
        .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.id, versionId)))
        .limit(1);
      if (!found) return undefined;
      const row = await findSummary(documentId, versionId);
      return row ? { row, snapshot: new Uint8Array(found.snapshot) } : undefined;
    },
  };
}
