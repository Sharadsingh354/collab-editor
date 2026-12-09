# Design decisions

Each entry: what was decided, what else was considered, and what it costs.

## Yjs (a CRDT) for collaboration

**Chosen:** Yjs with y-protocols. **Considered:** operational transformation (ShareDB), last-write-wins
per paragraph. **Why:** a CRDT merges edits with no central ordering, which makes offline edits,
reconnects and multiple server instances straightforward: updates commute, so the order they
arrive in does not matter. **Cost:** documents carry edit history metadata, so they are larger than
the text alone, and restoring an old version needs care (see below).

## A custom WebSocket server rather than Hocuspocus

**Chosen:** `ws` plus y-protocols. **Considered:** Hocuspocus (a ready-made Yjs server).
**Why:** the point of the project is to show the protocol and its failure modes: tickets,
role enforcement on writes, save acknowledgements, presence sanitising. **Cost:** more code to own.
The seams (`UpdatesRepository`, `TicketStore`, `Bus`) would let Hocuspocus be swapped in.

## Tickets for WebSocket authentication

**Chosen:** a single-use, 30-second ticket from an authenticated REST call. **Considered:** cookie on
the upgrade request, token in the URL. **Why:** cookies make cross-site WebSocket hijacking possible
unless every upgrade checks origin perfectly; a long-lived token in a URL ends up in logs. A ticket is
useless if leaked a minute later. **Cost:** one extra request per (re)connect, and Redis as a
dependency for ticket storage.

## Cookie sessions with rotating refresh tokens

**Chosen:** HttpOnly cookies, a 15-minute access JWT, an opaque 7-day refresh token that rotates, with
reuse detection that ends the whole session. **Considered:** JWT in localStorage. **Why:** script
cannot read HttpOnly cookies, so XSS cannot steal a session; rotation makes a stolen refresh token
detectable. **Cost:** CSRF has to be handled (SameSite=Lax plus an Origin check), and a revoked access
token stays valid until it expires (15 minutes).

## One access check for every path

**Chosen:** `PermissionService.authorize(user, document, capability)` for REST, tickets, the socket,
versions and sharing. **Why:** authorization bugs live in the gaps between checks. Having one gate, and
a test that states the expected result for every role and operation by hand, means a rule change is a
deliberate edit in one place. 404 is returned for "no access" and "does not exist" alike, so the API
never confirms that someone else's document exists.

## Content stored as an update log, compacted

**Chosen:** append Yjs updates, batch them (about 500 ms), compact into one row after 200 writes or 5
minutes. **Considered:** write the whole document on every change; store only periodic snapshots.
**Why:** appends are cheap and safe from several instances; a snapshot-only scheme loses the changes
since the last snapshot on a crash. **Cost:** compaction is a moving part (guarded by an advisory lock).

## Versions are snapshots; restoring is a forward edit

**Chosen:** full snapshots in their own table; restore deletes the page's content and inserts copies
of the old version's content, in one transaction on the live document. **Considered:** replace the
Yjs document with the old one (would disconnect everyone and break undo for all), or diff the two and
apply a minimal edit (more precise, much more complex). **Why:** a forward edit syncs like any
other change and is itself recorded. **Cost:** replacing wholesale means a keystroke in flight at the
exact moment can be absorbed; mitigated by saving the page as it was, in the same step, as a version.

## Invite links that are signed, not stored

**Chosen:** the token is the link's id plus an HMAC of it. **Considered:** a random token stored hashed.
**Why:** a hashed token can never be shown to the owner again; a signed one can be re-derived, while a
database leak still cannot be turned into a working link. **Cost:** rotating the signing secret
invalidates every link.

## Presence is rewritten by the server

**Chosen:** the server replaces each client's identity in awareness updates with the authenticated
one, keeps only a small well-formed cursor, and limits which client ids a connection may speak for.
**Why:** presence is client-supplied; unchecked, anyone could appear as someone else or erase
another person's cursor.

## Real PostgreSQL in the API tests

**Chosen:** tests run against a real database. **Considered:** mocking the repositories. **Why:** the
behaviour that matters (unique constraints, transactions, token rotation, ordering, cascades) is
exactly what mocks hide. **Cost:** tests need `pnpm db:up`.

## Tiptap 2

**Chosen:** the 2.x line. **Why:** its Yjs collaboration and cursor extensions are the most widely
used and documented; version 3 renames several of them. Moving to 3 is mostly renaming.

## A pnpm monorepo, shared package consumed as source

**Chosen:** `apps/web`, `apps/api`, `packages/shared` (Zod schemas, roles, constants). **Why:** the
client and server validate with the same schemas and cannot drift apart. The shared package has no
build step; Vite, Vitest and tsx compile it directly.

## The API runs from TypeScript source (tsx)

**Chosen:** `tsx` runs the API directly; there is no compiled API build. **Why:** deployment is out of
scope, so a build step would be machinery with nothing to deploy. **Cost:** a production setup would
add a build (or keep tsx) as part of its own packaging.

## Configuration is validated at startup, and dependencies are injected

**Chosen:** a Zod schema validates every environment variable when the API starts and reports all
problems together; `createApp(...)` receives its database, clock, hasher, rate limits and collaboration
server as arguments. **Why:** misconfiguration should fail loudly before serving traffic, and tests
need to control the clock and limits (aging a token, tripping a rate limit) without sleeping or global
state.
