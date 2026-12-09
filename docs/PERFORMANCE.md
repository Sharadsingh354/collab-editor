# Performance notes

## Targets (from the PRD)

| Area            | Target                                                         |
| --------------- | -------------------------------------------------------------- |
| Sync latency    | p95 under 150 ms with 5 editors on one document                |
| Concurrency     | 10 editors per document; 50 active documents on one instance   |
| Large documents | a document of about 100 pages opens in under 2 seconds         |
| Durability      | no acknowledged update lost when the server is killed mid-edit |

`pnpm load-test` measures the first three (see [BENCHMARKS.md](BENCHMARKS.md)); the durability tests
are in `modules/collaboration/collaboration.test.ts`.

## How the hot paths are built

| Path                    | Design                                                                                 | Why                                                             |
| ----------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Every keystroke         | Yjs sends a small update; the server relays it to the others and queues it for storage | The whole document is never resent                              |
| Writing to the database | Updates are batched for about 500 ms into one row                                      | One write per burst of typing, not per keystroke                |
| Loading a document      | Apply the document's update rows in order                                              | Compaction keeps this to a handful of rows                      |
| Compaction              | After 200 writes or every 5 minutes; one merged row replaces many                      | Bounded load time; advisory lock keeps instances from colliding |
| Presence                | In memory only, never stored; cursors are small and sanitised                          | Cursor movement is the highest-volume traffic                   |
| Dashboard list          | Joins the user's permission rows to documents, newest first, keyset pagination         | Stable and cheap at any page depth                              |

## Query and index review

`pnpm explain` loads synthetic data (20,000 documents, 3,000 of them shared with one user, 300
update rows and 500 versions on one document) inside a transaction, prints `EXPLAIN (ANALYZE,
BUFFERS)` for each query below, and rolls back. What each should show:

| Query                                 | Index it relies on                                                                | What to look for                                                                                                                                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard list and search             | `document_permissions_user_id_idx`, then the documents primary key                | An index scan on the user's permission rows, then a sort of that user's documents only. A title search filters inside that set, which is why a trigram index is not needed: it would help a global search, not this one. |
| Access check (every document request) | unique `(document_id, user_id)` on permissions                                    | A single index lookup                                                                                                                                                                                                    |
| Load a document                       | `document_updates_document_id_id_idx`                                             | An index scan returning rows in id order, with no sort                                                                                                                                                                   |
| Version history                       | `document_versions_document_id_created_at_idx` on `(document_id, created_at, id)` | An index scan, read backwards, stopping at the limit, with no sort                                                                                                                                                       |
| Latest version time                   | the same index                                                                    | One index lookup                                                                                                                                                                                                         |
| Active share link                     | partial unique index `(document_id) WHERE disabled_at IS NULL`                    | A single index lookup                                                                                                                                                                                                    |

### Changes made in this review

- **`document_versions` index extended from `(document_id, created_at)` to `(document_id,
created_at, id)`** (migration `0005`). The history query orders by `created_at DESC, id DESC`;
  without `id` in the index, Postgres has to sort ties after reading the index. With it, it reads in
  order and stops at the limit.
- **Reviewed and kept:** `documents(owner_id, updated_at)` is not used by the dashboard (which goes
  through permissions) but serves the foreign key when a user's documents are cascade-deleted.
  `document_permissions(user_id)` serves both the dashboard and its foreign key.
- **Reviewed and left alone:** foreign keys on `document_versions.created_by` and `restored_from`,
  and `document_share_links.document_id` for non-active rows, have no index. They are only read when
  a user or document is hard-deleted, which the application does not do on a normal path.

## Known costs

- A document is held in memory while anyone has it open and for 30 seconds after, so memory use
  follows the number of open documents and their size.
- Versions are never pruned, so `document_versions` grows with use; the history list reads only the
  latest 100.
- Rate-limit counters are per instance.
