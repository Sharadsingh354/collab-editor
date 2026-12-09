import { sql } from 'drizzle-orm';
import {
  bigserial,
  type AnyPgColumn,
  check,
  customType,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('users_email_lowercase', sql`${table.email} = lower(${table.email})`)],
);

/**
 * One row per issued refresh token. Rotating a token revokes the old row and inserts a new one in
 * the same family; presenting a revoked token revokes the whole family (theft detection).
 */
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_family_id_idx').on(table.familyId),
  ],
);

// Keep in sync with ROLES in @collab/shared (a test asserts they match).
export const documentRole = pgEnum('document_role', ['owner', 'editor', 'viewer']);

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default('Untitled document'),
    // The API always supplies these timestamps itself, in millisecond precision, because the list
    // cursor is a (updatedAt, id) pair that travels through JavaScript Dates.
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Soft delete: a non-null value hides the document from everyone. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('documents_owner_id_updated_at_idx').on(table.ownerId, table.updatedAt)],
);

/** Who can open a document and as what. The owner has a row here too, so access checks are uniform. */
export const documentPermissions = pgTable(
  'document_permissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: documentRole('role').notNull(),
    grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('document_permissions_document_user_unique').on(table.documentId, table.userId),
    index('document_permissions_user_id_idx').on(table.userId),
    // Exactly one owner per document.
    uniqueIndex('document_permissions_one_owner')
      .on(table.documentId)
      .where(sql`${table.role} = 'owner'`),
  ],
);

/**
 * An invite link for a document. Only the link's id is stored; the URL's token is derived from it
 * with a server secret (see modules/sharing/link-tokens.ts). At most one link per document is
 * active, and turning a link off keeps its row so the history is not lost.
 */
export const documentShareLinks = pgTable(
  'document_share_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    role: documentRole('role').notNull(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // A link can invite someone to edit or view, never to own.
    check('document_share_links_not_owner', sql`${table.role} <> 'owner'`),
    uniqueIndex('document_share_links_one_active')
      .on(table.documentId)
      .where(sql`${table.disabledAt} IS NULL`),
  ],
);

// Postgres bytea, as a Node Buffer.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

export const versionReason = pgEnum('version_reason', ['auto', 'before_restore', 'restored']);

/**
 * A full snapshot of a document's Yjs state at one moment. Unlike document_updates (which is
 * compacted and pruned), versions are kept, so any of them can be previewed or restored.
 */
export const documentVersions = pgTable(
  'document_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    snapshot: bytea('snapshot').notNull(),
    reason: versionReason('reason').notNull(),
    /** Who is responsible: the last editor for an automatic snapshot, the restorer otherwise. */
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** For a "restored" version, the version whose content was brought back. */
    restoredFrom: uuid('restored_from').references((): AnyPgColumn => documentVersions.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Matches the history query (newest first, ties broken by id), so it reads the index in order
  // and stops after the limit instead of sorting the document's versions.
  (table) => [
    index('document_versions_document_id_created_at_idx').on(
      table.documentId,
      table.createdAt,
      table.id,
    ),
  ],
);

/**
 * The persisted content of a document: a log of Yjs updates. Loading a document applies every row
 * for it; compaction replaces many rows with one merged row, so the log stays short. Order does not
 * matter to Yjs, which is what makes appends from several server instances safe.
 */
export const documentUpdates = pgTable(
  'document_updates',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    update: bytea('update').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('document_updates_document_id_id_idx').on(table.documentId, table.id)],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type RefreshTokenRow = typeof refreshTokens.$inferSelect;
export type NewRefreshTokenRow = typeof refreshTokens.$inferInsert;
export type DocumentRow = typeof documents.$inferSelect;
export type NewDocumentPermissionRow = typeof documentPermissions.$inferInsert;
export type ShareLinkRow = typeof documentShareLinks.$inferSelect;
export type VersionRow = typeof documentVersions.$inferSelect;
