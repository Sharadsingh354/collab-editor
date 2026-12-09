# Collab Editor

A real-time collaborative document editor in the spirit of Google Docs. People write together in the
same document and see each other's changes and cursors as they type; documents save themselves, can
be shared with roles, and keep a history you can preview and restore.

Built with React, TypeScript, Tiptap, Yjs, Node.js, WebSockets, PostgreSQL and Redis, as a portfolio
project that shows real-time systems, concurrent data, and secure authorization done carefully.

![Architecture](docs/diagrams/architecture.svg)

## What it does

- **Rich-text editing:** headings, bold, italic, underline, strikethrough, font size, text and
  highlight colors, alignment, lists, quotes, rules, links, images (upload, paste, drop), tables, undo
  and redo, word count.
- **Real-time collaboration:** concurrent edits merge without losing anything; live cursors,
  selections and an avatar list; edits made offline merge when you reconnect.
- **Saving you can trust:** the "Saved" indicator appears only after the server has stored your
  changes. If the database fails you are told, and nothing is dropped.
- **Sharing and permissions:** owner, editor and viewer roles; share by email or invite link; changes
  take effect immediately, even for people who are connected.
- **Version history:** automatic snapshots, a read-only preview of any version, and restore that
  syncs to everyone and can itself be undone.
- **Accounts:** cookie sessions with rotating refresh tokens, rate limiting, and protections against
  the common web attacks ([SECURITY.md](docs/SECURITY.md)).

## Quick start

You need Node.js 20.19 or newer, Docker, and pnpm (`corepack enable` provides it).

```bash
git clone <this repository> collab-editor && cd collab-editor
pnpm install
cp .env.example .env
pnpm dev
```

Then open **http://localhost:5173** (exactly that address: the API only accepts state-changing
requests from `WEB_ORIGIN`). Create an account and a document. To see collaboration, open a second
browser (or a private window), create another account, and share the document with it from the Share
button.

`pnpm dev` starts PostgreSQL and Redis in Docker, applies the database migrations, then runs the API
(port 4000) and the web app (port 5173). First time only, run `pnpm format` once so Prettier
normalises every file, then commit `pnpm-lock.yaml`.

## Commands

| Command                                             | What it does                                                                   |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| `pnpm dev`                                          | Start the databases, run migrations, run the API and the web app               |
| `pnpm check`                                        | Lint, type-check and run the unit and integration tests (needs `pnpm db:up`)   |
| `pnpm e2e:install`                                  | One-time: install the browser the end-to-end tests use                         |
| `pnpm e2e`                                          | Browser tests of the ten user workflows and accessibility (needs Docker)       |
| `pnpm load-test`                                    | Measure real-time latency and throughput ([BENCHMARKS.md](docs/BENCHMARKS.md)) |
| `pnpm explain`                                      | Show query plans for the hot queries ([PERFORMANCE.md](docs/PERFORMANCE.md))   |
| `pnpm db:up` / `db:down` / `db:reset`               | Start, stop, or wipe and restart the local databases                           |
| `pnpm db:migrate`                                   | Apply pending migrations to the development database                           |
| `pnpm lint`, `format`, `typecheck`, `test`, `build` | The individual steps of `check`                                                |

## Testing

| Layer           | Tool                              | What it covers                                                                       |
| --------------- | --------------------------------- | ------------------------------------------------------------------------------------ |
| Unit            | Vitest                            | Pure logic: tokens, rules, queues, limiters, sanitising, client helpers              |
| API integration | Vitest + Supertest, real Postgres | Every endpoint, the permission matrix for every role, security behaviour             |
| Collaboration   | Vitest + real WebSocket clients   | Convergence, offline merge, persistence, restart recovery, revocation, abuse limits  |
| End to end      | Playwright, two browser contexts  | The ten workflows from sign-up to restoring a version, plus axe accessibility checks |

[docs/COMPLETION-CHECKLIST.md](docs/COMPLETION-CHECKLIST.md) maps each of the project's completion
criteria to the tests that check it.

## Documentation

|                                      |                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| [Architecture](docs/ARCHITECTURE.md) | The system, the WebSocket flow, the data model, failure behaviour                  |
| [Features](docs/FEATURES.md)         | How each feature works, endpoint by endpoint                                       |
| [Decisions](docs/DECISIONS.md)       | What was chosen, what else was considered, and the cost                            |
| [Security](docs/SECURITY.md)         | Threats, defences, the tests that check them, and what is deliberately not covered |
| [Performance](docs/PERFORMANCE.md)   | Hot paths, query and index review                                                  |
| [Benchmarks](docs/BENCHMARKS.md)     | How to measure latency and capacity, and where to record results                   |
| [Demo](docs/DEMO.md)                 | A 90-second demo script and a manual smoke list                                    |

## Configuration

Copy `.env.example` to `.env`. The API validates everything at startup and lists every problem at once.

| Variable                                                                                 | Default                 | Purpose                                                                            |
| ---------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------- |
| `DATABASE_URL`, `REDIS_URL`                                                              | local Docker services   | Connections                                                                        |
| `WEB_ORIGIN`                                                                             | `http://localhost:5173` | The one origin allowed to call the API and open sockets                            |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`                                                | development values      | At least 32 characters and different; development values are refused in production |
| `CLOUDINARY_URL`                                                                         | unset                   | Enables image upload. Without it, images can still be inserted by link             |
| `TRUST_PROXY`                                                                            | `0`                     | Reverse proxies in front of the API, so rate limits see real client addresses      |
| `RATE_LIMIT_SCALE`                                                                       | `1`                     | Multiplies every rate limit. For load tests and test runs only                     |
| `COLLAB_EVICT_DELAY_MS`, `COLLAB_VERSION_INTERVAL_MS`, `COLLAB_VERSION_UPDATE_THRESHOLD` | 30 s, 10 min, 100       | Collaboration tuning                                                               |

## Repository layout

```
apps/web         React client (Vite, Tailwind CSS 4, TanStack Query)
apps/api         Express 5 REST API; the collaboration server joins it in Phase 4
packages/shared  Zod schemas, roles and permission matrix, constants shared by both apps
docker/          Database initialisation scripts
```

API code is layered by feature under `apps/api/src/modules/<feature>`: routes (HTTP), service
(logic), and later repository (SQL) and schemas (validation). Infrastructure clients live in
`src/infra`, cross-cutting middleware in `src/middleware`, configuration in `src/config`.

`e2e/` holds the Playwright suite, `docs/` the documentation, and `apps/api/scripts/` the load-test
and query-plan scripts.

## Troubleshooting

- **Port 5432 or 6379 is already in use.** Stop the local PostgreSQL or Redis, or change the
  published ports in `docker-compose.yml` and the URLs in `.env`.
- **The `collab_test` database is missing.** `docker/postgres/init.sql` only runs when the data
  volume is first created. Run `pnpm db:reset`.
- **The API exits with "Invalid environment configuration".** Copy `.env.example` to `.env`.
- **`pnpm e2e` cannot connect to the database.** It uses its own database, `collab_e2e`, on the same
  Postgres; it is created automatically. Make sure `pnpm db:up` is running.
- **A reconnecting indicator that never settles.** Check that Redis is running: WebSocket tickets are
  stored there.

## Status

| Phase | Scope                                   | State |
| ----- | --------------------------------------- | ----- |
| 0     | Monorepo, tooling, local services, CI   | Done  |
| 1     | Database schema and authentication      | Done  |
| 2     | Document management                     | Done  |
| 3     | Rich text editor                        | Done  |
| 4     | Real-time collaboration and persistence | Done  |
| 5     | Sharing and permissions                 | Done  |
| 6     | Version history and recovery            | Done  |
| 7     | Testing, optimization and polish        | Done  |

## Scope and limits

Deployment, email, folders, templates, offline-first editing, tracked changes, AI features and mobile
apps are outside this project. Known limits are listed where they matter: restore replaces the page
wholesale ([FEATURES.md](docs/FEATURES.md#version-history)), and what the security work does not
cover is in [SECURITY.md](docs/SECURITY.md#deliberately-not-covered).
