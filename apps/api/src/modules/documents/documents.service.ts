import {
  DEFAULT_DOCUMENT_TITLE,
  type DocumentListResponse,
  type DocumentSummary,
  type ListDocumentsQuery,
} from '@collab/shared';
import type { Database } from '@/db/client';
import { isUuid } from '@/lib/ids';
import { AppError } from '@/middleware/error-handler';
import {
  createPermissionsRepository,
  type DocumentAccess,
} from '@/modules/permissions/permissions.repository';
import {
  createPermissionService,
  documentNotFound,
} from '@/modules/permissions/permissions.service';
import { createUsersRepository } from '@/modules/users/users.repository';
import { createDocumentsRepository, type ListCursor } from './documents.repository';

export interface DocumentsService {
  create(userId: string, input: { title?: string | undefined }): Promise<DocumentSummary>;
  list(userId: string, query: ListDocumentsQuery): Promise<DocumentListResponse>;
  get(userId: string, documentId: string): Promise<DocumentSummary>;
  rename(userId: string, documentId: string, title: string): Promise<DocumentSummary>;
  remove(userId: string, documentId: string): Promise<void>;
}

export interface DocumentsServiceDeps {
  db: Database;
  now?: () => Date;
  /** Called after a document is deleted, e.g. to disconnect people editing it. */
  onDeleted?: (documentId: string) => Promise<void>;
}

export function toDocumentSummary({ document, role, ownerName }: DocumentAccess): DocumentSummary {
  return {
    id: document.id,
    title: document.title,
    role,
    owner: { id: document.ownerId, displayName: ownerName },
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
  };
}

export function encodeCursor(document: { updatedAt: Date; id: string }): string {
  const payload = JSON.stringify({ t: document.updatedAt.toISOString(), id: document.id });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

const invalidCursor = () =>
  new AppError(400, 'VALIDATION_FAILED', 'Check the highlighted fields.', {
    fields: { cursor: 'Invalid cursor.' },
  });

export function decodeCursor(cursor: string): ListCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof parsed === 'object' && parsed !== null && 't' in parsed && 'id' in parsed) {
      const { t, id } = parsed as { t: unknown; id: unknown };
      if (typeof t === 'string' && typeof id === 'string' && isUuid(id)) {
        const updatedAt = new Date(t);
        if (!Number.isNaN(updatedAt.getTime())) return { updatedAt, id };
      }
    }
  } catch {
    // fall through to the error below
  }
  throw invalidCursor();
}

export function createDocumentsService({
  db,
  now = () => new Date(),
  onDeleted,
}: DocumentsServiceDeps): DocumentsService {
  const documents = createDocumentsRepository(db);
  const permission = createPermissionService(db);

  return {
    async create(userId, input) {
      const owner = await createUsersRepository(db).findById(userId);
      if (!owner) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');

      const timestamp = now();
      // The document and its owner permission are created together or not at all.
      const document = await db.transaction(async (tx) => {
        const created = await createDocumentsRepository(tx).create({
          ownerId: userId,
          title: input.title ?? DEFAULT_DOCUMENT_TITLE,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        await createPermissionsRepository(tx).insert({
          documentId: created.id,
          userId,
          role: 'owner',
          grantedBy: userId,
        });
        return created;
      });

      return toDocumentSummary({ document, role: 'owner', ownerName: owner.displayName });
    },

    async list(userId, query) {
      const after = query.cursor ? decodeCursor(query.cursor) : undefined;
      // One extra row tells us whether another page exists without a second query.
      const rows = await documents.list(userId, {
        query: query.query || undefined,
        limit: query.limit + 1,
        after,
      });

      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      return {
        documents: page.map(toDocumentSummary),
        nextCursor: rows.length > query.limit && last ? encodeCursor(last.document) : null,
      };
    },

    async get(userId, documentId) {
      return toDocumentSummary(await permission.authorize(userId, documentId, 'read'));
    },

    async rename(userId, documentId, title) {
      // Renaming is a content-level change, so anyone who can edit may do it.
      const access = await permission.authorize(userId, documentId, 'edit');
      const updated = await documents.rename(documentId, title, now());
      if (!updated) throw documentNotFound(); // deleted between the check and the update
      return toDocumentSummary({ ...access, document: updated });
    },

    async remove(userId, documentId) {
      await permission.authorize(userId, documentId, 'delete');
      if (!(await documents.softDelete(documentId, now()))) throw documentNotFound();
      await onDeleted?.(documentId);
    },
  };
}
