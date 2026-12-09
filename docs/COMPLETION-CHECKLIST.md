# Completion checklist

The PRD's completion criteria, each with the tests that check it. Run `pnpm db:up && pnpm check` for
the unit and integration tests and `pnpm e2e` for the browser tests; tick the last column when they
pass on your machine.

| #   | Criterion                                                  | Checked by                                                                                                                                                        | Passes here |
| --- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 1   | Users can register and authenticate securely               | `auth.routes.test.ts` (sign-up, sign-in, rotation, reuse detection, logout); `security.test.ts` (cookies, rate limits); e2e workflow 1                            | [ ]         |
| 2   | Users can create, edit, search and delete documents        | `documents.routes.test.ts` (CRUD, search, paging, soft delete); e2e workflows 2 and 3                                                                             | [ ]         |
| 3   | The editor supports the specified rich-text features       | e2e workflow 3 (headings, bold, bullet list, persistence); the other formats are built to the PRD list and covered by the manual smoke list in [DEMO.md](DEMO.md) | [ ]         |
| 4   | Multiple users can edit the same document at once          | `collaboration.test.ts` ("real-time editing"); e2e workflows 6 and 7                                                                                              | [ ]         |
| 5   | Concurrent edits sync without losing valid changes         | `collaboration.test.ts` (simultaneous edits, offline merge, two instances); e2e workflow 7                                                                        | [ ]         |
| 6   | Live cursors and presence work                             | `collaboration.test.ts` (presence appears and clears, spoofing replaced); `awareness-state.test.ts`; e2e workflows 6 and 8                                        | [ ]         |
| 7   | Sharing and permissions are enforced                       | `permission-matrix.test.ts` (every role and operation, REST and WebSocket); `sharing.routes.test.ts`; `route-inventory.test.ts`; e2e workflows 5 and 9            | [ ]         |
| 8   | Changes are persisted automatically                        | `collaboration.test.ts` ("persistence": stored when acknowledged, compaction, database failure and recovery); e2e workflow 4                                      | [ ]         |
| 9   | Documents recover correctly after reconnection             | `collaboration.test.ts` (reconnect merge, server restart); `update-queue.test.ts`                                                                                 | [ ]         |
| 10  | Previous versions can be viewed and restored               | `versions.routes.test.ts` (automatic versions, preview, restore, undo of a restore, failure case); e2e workflow 10                                                | [ ]         |
| 11  | Unit, integration, collaboration and end-to-end tests pass | `pnpm check` and `pnpm e2e`; CI runs both                                                                                                                         | [ ]         |

## Beyond the PRD

| Area                                                       | Checked by                                        |
| ---------------------------------------------------------- | ------------------------------------------------- |
| Every route requires a session unless documented as public | `security.test.ts`, `route-inventory.test.ts`     |
| Abuse limits (message flood, full documents, rate limits)  | `collaboration.test.ts`, `security.test.ts`       |
| Accessibility (automated rules, keyboard use)              | `e2e/tests/accessibility.spec.ts`                 |
| Query plans on the hot paths                               | `pnpm explain` ([PERFORMANCE.md](PERFORMANCE.md)) |
| Latency and capacity                                       | `pnpm load-test` ([BENCHMARKS.md](BENCHMARKS.md)) |

## Tests written

| Kind                                                                        | Test definitions                   | Needs                      |
| --------------------------------------------------------------------------- | ---------------------------------- | -------------------------- |
| Shared package (schemas, roles, colors)                                     | 30                                 | nothing                    |
| Web (client logic: API client, URLs, dates, status, presence, labels)       | 59                                 | nothing                    |
| API, pure logic (tokens, queue, limiter, bus, sanitising, routes inventory) | 87                                 | nothing                    |
| API, integration and collaboration                                          | 168 (several expand to many cases) | Postgres, Redis            |
| End-to-end and accessibility                                                | 16                                 | Postgres, Redis, a browser |

## Verification status when this was written

The environment these phases were written in had no network, so packages could not be installed and
no database, Redis, Yjs or browser was available. What that means in practice:

- **Executed:** all 176 tests in the first three rows of the table above (they need nothing), through a minimal
  stand-in for Vitest, using the real Zod and the real project source. Every source file was also
  syntax-checked, and the Mermaid diagrams were rendered.
- **Written but never run:** everything that needs Postgres, Redis, Yjs, Tiptap or a browser. That is
  most of the integration, collaboration and end-to-end tests, the editor, and the scripts.
- **Not type-checked:** `pnpm typecheck` has not been run against the real dependencies.

So the first `pnpm install && pnpm check` and `pnpm e2e` on a real machine are the actual
verification. Expect to fix some small things (a typing mismatch, a selector, a version). The suites
are the safety net for doing so.
