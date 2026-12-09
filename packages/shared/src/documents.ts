import { z } from 'zod';
import {
  DOCUMENT_LIST_DEFAULT_LIMIT,
  DOCUMENT_LIST_MAX_LIMIT,
  DOCUMENT_SEARCH_MAX_LENGTH,
  DOCUMENT_TITLE_MAX_LENGTH,
} from './constants';
import { ROLES } from './roles';

const titleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title.')
  .max(DOCUMENT_TITLE_MAX_LENGTH, `Use ${DOCUMENT_TITLE_MAX_LENGTH} characters or fewer.`);

/** A missing title is fine: the server names the document "Untitled document". */
export const createDocumentSchema = z.object({ title: titleSchema.optional() });
export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;

export const renameDocumentSchema = z.object({ title: titleSchema });
export type RenameDocumentInput = z.infer<typeof renameDocumentSchema>;

export const listDocumentsQuerySchema = z.object({
  query: z.string().trim().max(DOCUMENT_SEARCH_MAX_LENGTH).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(DOCUMENT_LIST_MAX_LIMIT)
    .default(DOCUMENT_LIST_DEFAULT_LIMIT),
});
export type ListDocumentsQuery = z.infer<typeof listDocumentsQuerySchema>;

/** A document as one particular user sees it: `role` is that user's role on it. */
export const documentSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  role: z.enum(ROLES),
  owner: z.object({ id: z.uuid(), displayName: z.string() }),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentSummary = z.infer<typeof documentSchema>;

export const documentResponseSchema = z.object({ document: documentSchema });
export type DocumentResponse = z.infer<typeof documentResponseSchema>;

export const documentListResponseSchema = z.object({
  documents: z.array(documentSchema),
  nextCursor: z.string().nullable(),
});
export type DocumentListResponse = z.infer<typeof documentListResponseSchema>;
