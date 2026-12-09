# How each feature works

The design and behaviour of every feature, with the reasoning behind it. For the system as a whole
see [ARCHITECTURE.md](ARCHITECTURE.md); for why the main choices were made see
[DECISIONS.md](DECISIONS.md).

## Authentication

Cookie-based sessions, all handled by the API (`apps/api/src/modules/auth`).

| Endpoint                  | Purpose                                            |
| ------------------------- | -------------------------------------------------- |
| `POST /api/auth/register` | Create an account and sign in                      |
| `POST /api/auth/login`    | Sign in                                            |
| `POST /api/auth/refresh`  | Rotate the refresh token, issue a new access token |
| `POST /api/auth/logout`   | End the session (revokes the refresh-token family) |
| `GET /api/auth/me`        | The signed-in user                                 |
| `PATCH /api/auth/me`      | Update display name and picture link               |

- **Access token:** a JWT (HS256) valid for 15 minutes, in an HttpOnly cookie.
- **Refresh token:** a random opaque value valid for 7 days, in an HttpOnly cookie scoped to
  `/api/auth`. Only an HMAC-SHA256 of it (keyed with `JWT_REFRESH_SECRET`) is stored.
- **Rotation and theft detection:** every refresh revokes the presented token and issues a new one
  in the same family. Presenting an already-rotated token revokes the whole family, so a stolen
  copy and the real session both end.
- **Passwords:** argon2id. A login for an unknown email still performs a hash verification, so the
  response is identical in content and similar in timing to a wrong password.
- **Protections:** helmet, CORS allow-list, an Origin check on state-changing requests (CSRF),
  `SameSite=Lax` cookies, `Cache-Control: no-store` on auth responses, and rate limits (10 sign-in
  or sign-up attempts per 15 minutes per IP, 60 refreshes).
- **Web app:** the client refreshes silently when a request returns 401 and retries it once;
  simultaneous failures share a single refresh.

## Documents and permissions

| Endpoint                            | Who                   | Notes                                      |
| ----------------------------------- | --------------------- | ------------------------------------------ |
| `POST /api/documents`               | any signed-in user    | Creates the document and its owner row     |
| `GET /api/documents`                | any signed-in user    | Own and shared; `query`, `cursor`, `limit` |
| `GET /api/documents/:documentId`    | owner, editor, viewer |                                            |
| `PATCH /api/documents/:documentId`  | owner, editor         | Rename                                     |
| `DELETE /api/documents/:documentId` | owner                 | Soft delete (`deleted_at`)                 |

- **One gate for access.** Every document operation calls `PermissionService.authorize(userId,
documentId, capability)`, which uses the role matrix in `@collab/shared`. The WebSocket server
  (Phase 4) and version history (Phase 6) will call the same function.
- **404 versus 403.** A user with no access, a deleted document, an unknown id and a malformed id
  all get 404, so the API never confirms that someone else's document exists. A user who can open
  the document but lacks the capability gets 403.
- **The owner has a permission row too**, created in the same transaction as the document, so
  access checks are uniform. A partial unique index allows only one owner per document.
- **Listing** is keyset-paginated on `(updatedAt, id)`, so pages stay correct while documents
  change. Search is a case-insensitive title match with `%` and `_` escaped, always scoped to
  documents the caller can access. Timestamps are written by the API in millisecond precision so
  the cursor round-trips exactly.

## Editor

Tiptap 2 (ProseMirror) bound to a Yjs document, which a WebSocket provider keeps in sync with the
server (see the next section).

- **Formatting:** bold, italic, underline, strikethrough, font size, text color, highlight,
  headings 1 to 3, alignment, bulleted and numbered lists, quotes, horizontal rules, links,
  images, tables (with row and column controls), undo and redo (per user, via Yjs), word count.
- **Shortcuts:** the Tiptap defaults (bold, italic, underline, undo, redo, lists, headings) plus
  `Mod+K` for links.
- **Links:** only `http`, `https` and `mailto` are accepted; script-capable schemes are rejected.
- **Font size** is a custom extension. Values are checked on input, paste and render so only plain
  pixel sizes can reach the style attribute, including values arriving from other collaborators.
- **Images:** upload (`POST /api/uploads/image`, Cloudinary), paste, drag and drop, or insert by an
  `https://` link. The server checks the file's actual bytes (PNG, JPEG, GIF or WebP; no SVG),
  enforces 5 MB, and rate-limits per IP. With no `CLOUDINARY_URL` set, uploads answer 503 and
  insert-by-link still works.
- **Viewers** get a read-only editor with followable links.

## Real-time collaboration

```
browser (Tiptap + Yjs + CollabProvider) <-- WebSocket --> API server (hub -> session per document)
                                                              |  \-- Redis pub/sub: other API instances
                                                              \----- PostgreSQL: document_updates
```

**Connecting.** A WebSocket cannot send cookies or headers the way `fetch` can, so the browser
first calls `POST /api/documents/:id/ticket` (cookie-authenticated, permission checked) and gets a
random 30-second ticket that works once. It then opens `/collaboration/:id?ticket=...`. The server
checks the `Origin` header, consumes the ticket, and checks the user's permission again at that
moment, so access revoked after the ticket was issued still counts. Failures are sent as WebSocket
close codes the browser can read: `4401` (ticket invalid, fetch a new one) and `4403` (no access).

**Protocol.** The standard y-websocket messages (sync and awareness, via `y-protocols`) plus three
of our own: `saveRequest`, `saveAck` and `saveFailed`, defined in `packages/shared/src/collab.ts`.
Edits travel as small Yjs updates; the whole document is sent only when someone joins.

**Saving.** The server batches updates for 500 ms and writes them to `document_updates` (one row
per batch, together with the document's `updated_at`). The "Saved" indicator is exact: after local
changes the client sends `saveRequest(n)`, and the server answers `saveAck(n)` only once everything
sent before it is in the database. If the database fails, updates stay in memory, clients are told
(`saveFailed`, shown as "Could not save. Retrying…"), and writes retry with backoff. A document is
not dropped from server memory while it has unsaved updates.

**Compaction.** After 200 writes, or every 5 minutes if there is anything to merge, the rows for a
document are replaced by one row holding the same content, in a single transaction guarded by a
per-document advisory lock. A document therefore loads from a handful of rows, not its whole history.

**Reconnecting.** The client reconnects with exponential backoff and jitter (and immediately when
the browser comes back online), fetching a fresh ticket each time. On reconnect Yjs exchanges only
what each side is missing, so edits made offline are merged, not overwritten.

**Permissions on the socket.** Roles are enforced on the server: updates from a viewer are discarded
whatever the client sends. Deleting a document or removing someone closes the affected sockets with
`4403`; changing someone's role closes them with `4410`, which tells the browser to reconnect and
pick up the new role. Both reach every server instance over Redis.

**Presence and cursors.** Awareness is ephemeral and never stored. Because it is client-supplied,
the server rewrites it: the identity (name, color, avatar) comes from the authenticated user, not
from what the client claims, only a small well-formed cursor is kept, and a connection can speak
only for its own client ids.

**Several server instances.** Each instance holds the documents its users have open. Updates and
presence are exchanged over Redis pub/sub (`collab:doc:<id>`); a newly loaded document asks other
instances for anything not yet in the database. Yjs updates commute, so instances can append to the
same log independently.

**Limits worth knowing.** Presence for a user whose instance dies lingers up to 30 seconds. Messages
are not rate-limited per connection yet, and slow consumers are not disconnected; both belong to the
Phase 7 hardening pass.

## Sharing and permissions

Only the owner can share or manage access. Ownership has a single holder and cannot be handed out.

| Endpoint                                        | What it does                                        |
| ----------------------------------------------- | --------------------------------------------------- |
| `POST /api/documents/:id/share`                 | Give an existing user access (`editor` or `viewer`) |
| `GET /api/documents/:id/permissions`            | Who has access, and the current invite link         |
| `PATCH /api/documents/:id/permissions/:userId`  | Change someone's role                               |
| `DELETE /api/documents/:id/permissions/:userId` | Remove someone's access                             |
| `PUT /api/documents/:id/link`                   | Create the invite link, or change its role          |
| `DELETE /api/documents/:id/link`                | Turn the invite link off                            |
| `POST /api/links/:token/accept`                 | Join a document by invite link (signed-in users)    |

- **Enforced everywhere from one place.** REST, the ticket for the WebSocket, and the socket itself
  all go through `PermissionService.authorize`. `permission-matrix.test.ts` states the expected
  result for every role and operation by hand, over REST and over the WebSocket.
- **Immediate effect on open sessions.** Removing someone, or changing their role, disconnects their
  live sessions at once (on every server instance) rather than waiting for a token to expire.
- **Invite links are signed, not stored.** The token is `<link id>.<HMAC of the id>`, using a server
  secret. The database holds only the link's id and role, so a database leak cannot be turned into a
  working link, yet the owner can be shown the same URL again at any time. A link needs a signed-in
  account (no anonymous access), grants its role, never lowers an existing role and never touches the
  owner. At most one link is active per document; changing its role issues a new URL and the old one
  stops working. Turning a link off stops new joins but does not remove people who already joined.
- **Every bad link looks the same.** Forged, malformed, revoked and deleted-document links all answer
  404 with one message, so a link cannot be probed.
- **Sharing is by email, for existing accounts only.** There are no invitation emails (notifications
  are out of scope), so an unknown address is reported back to the owner.

## Version history

| Endpoint                                              | Who                   |
| ----------------------------------------------------- | --------------------- |
| `GET /api/documents/:id/versions`                     | owner, editor, viewer |
| `GET /api/documents/:id/versions/:versionId`          | owner, editor, viewer |
| `POST /api/documents/:id/versions/:versionId/restore` | owner, editor         |

**What a version is.** A full snapshot of the document's Yjs state in `document_versions`, with the
person responsible and why it exists: `auto`, `before_restore` or `restored`. Unlike the update log,
which is compacted, versions are kept. The detail endpoint returns the snapshot (base64) and the web
app renders it in a read-only editor on a standalone document, so previewing changes nothing.

**When one is taken.** Never per keystroke. An automatic version is due when the document has
changed and either 10 minutes have passed since the last one or 100 changes have piled up, and when
the last person leaves. Nothing is stored if the content is identical to the latest version. The
author is the last person to edit before the snapshot. These rules live in
`modules/versions/version-rules.ts`, the thresholds in `packages/shared/src/constants.ts`.

**Restoring.** Restore is a forward edit, not a rewind: on the live document, the current content is
deleted and copies of the old version's content are inserted in one transaction. It therefore
syncs to every connected person like any other change, across server instances, and is stored like
one. In the same step, with no `await` between them, the server captures the page as it is and
replaces it, so everything on the page (including an edit made a moment earlier) is in the
`before_restore` version. A `restored` version records the result and which version it came from. If
the safety copy cannot be stored the page is put back and the request fails, so a restore never
happens without its undo. Restoring the `before_restore` version undoes a restore. Restores of one
document run one at a time.

**Also covered in this phase.** The failure handling from Phase 4 (retry with backoff, "Could not
save" notice, no eviction while updates are unsaved) and a graceful shutdown that closes sockets,
flushes pending writes and takes a final version.

**Limits worth knowing.**

- Restore replaces the page wholesale, so a keystroke typed in the few milliseconds around the
  restore, by someone whose client had not yet received it, can be absorbed into the replaced
  content. Everything typed before it is in the `before_restore` version.
- If storing the safety copy fails, the page is put back by the same replace-all, with the same
  small window.
- With several server instances, the instance that handles a restore may not yet have another
  instance's last few hundred milliseconds of unsaved edits when it takes the "before" snapshot.
- Versions are never deleted and the history list shows the latest 100. A retention policy would be
  a natural next step.

## Database

Drizzle ORM on PostgreSQL. The schema lives in `apps/api/src/db/schema.ts` and migrations in
`apps/api/drizzle`. After changing the schema run `pnpm --filter @collab/api db:generate`, then
`pnpm db:migrate`.

**About the migrations.** `0000` to `0005` were written by hand to match `schema.ts` (the environment
they were written in could not run drizzle-kit), and they ship without drizzle-kit's snapshot files,
so `db:generate` cannot yet compute a diff against them. The simplest fix, on a database you are
happy to recreate (`pnpm db:reset`), is to delete `apps/api/drizzle` and run
`pnpm --filter @collab/api db:generate` once to produce a baseline from the schema, then continue
normally. Do not do this against a database that already has the current migrations applied: the new
baseline would try to create tables that exist.
