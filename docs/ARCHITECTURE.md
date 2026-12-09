# Architecture

![Architecture](diagrams/architecture.svg)

Three pieces: a React app, an API server, and the data services behind it.

- **Browser.** Tiptap edits a Yjs document. `CollabProvider` keeps that document in sync with the
  server over a WebSocket, reconnects by itself, and tracks when the server has confirmed changes
  are saved. Everything else (sign-in, documents, sharing, history) is ordinary REST through
  TanStack Query.
- **API server.** One Node process serves REST and WebSocket traffic. All access control goes
  through `PermissionService`, whether the caller arrived by REST or by WebSocket. The collaboration
  hub holds one in-memory session per open document. Run several instances and they stay in step
  through Redis.
- **Data.** PostgreSQL is the source of truth. Redis carries single-use WebSocket tickets and the
  pub/sub traffic between instances; it never holds document content. Cloudinary stores images.

## Connecting and editing

![WebSocket flow](diagrams/websocket-flow.svg)

Why it works this way:

1. **A ticket, not a cookie, opens the socket.** Browsers cannot attach headers to a WebSocket, and
   passing a long-lived token in a URL leaks it into logs. So the REST API hands out a random
   ticket that lives 30 seconds and works once.
2. **Permission is checked twice**: when the ticket is issued and again when the socket connects,
   so access removed in between is honoured.
3. **Only changes travel.** Yjs sends small updates. The whole document is sent only when someone
   joins, and only the part they are missing.
4. **"Saved" is exact.** The client asks the server to confirm; the server answers only after the
   database accepted everything sent before the request. If the database is down, the confirmation
   is withheld, the client says so, and writes retry with backoff.

## Data model

| Table                     | Holds                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------- |
| `users`, `refresh_tokens` | Accounts and rotating refresh tokens (hashed)                                         |
| `documents`               | Title, owner, timestamps, soft-delete marker                                          |
| `document_permissions`    | Who can open a document and as what (the owner has a row too; one owner per document) |
| `document_share_links`    | The invite link's id and role (the token is derived, not stored)                      |
| `document_updates`        | The document's content as a log of Yjs updates, compacted periodically                |
| `document_versions`       | Full snapshots for history: automatic, before a restore, after a restore              |

Content is stored as an update log rather than a blob because appends are cheap and commute, which
is what lets several server instances write to the same document without coordinating.
Compaction replaces many rows with one, under a per-document advisory lock, so loading stays fast.

## Restoring a version

![Restore flow](diagrams/restore-flow.svg)

A restore is an ordinary edit, not a rewind: it syncs to everyone, across instances, and lands in
the update log like any other change. The page as it was just before is captured in the same step
as the replacement, with no gap, so it cannot lose work typed a moment earlier.

## Scaling and failure behaviour

| Situation                  | What happens                                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| More users on one document | One in-memory session serves all of them; per-connection message budgets and a connection cap protect it                            |
| More documents or users    | Add API instances. Each holds the documents its users have open; Redis pub/sub keeps instances in step                              |
| Database unavailable       | Edits stay in memory, clients see "Could not save", writes retry; the document is not dropped from memory while updates are unsaved |
| Client loses connection    | Reconnects with backoff; Yjs exchanges only what each side lacks, so offline edits merge                                            |
| Server restarts            | Sockets close, pending writes are flushed first, clients reconnect and the document reloads from Postgres                           |
| Redis unavailable          | New WebSocket tickets cannot be issued, so new sessions cannot start; existing sessions keep working on their instance              |
| Slow or abusive client     | Rate-limited, then closed; a stalled consumer is dropped rather than buffered without limit                                         |

For the behaviour of each feature in detail see [FEATURES.md](FEATURES.md).
