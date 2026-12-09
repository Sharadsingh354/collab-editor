# Benchmarks

**No results have been recorded yet.** The script and method are in place; the numbers depend on
your machine, so they have to come from a run there. Fill the table below from the JSON the script
writes.

## Method

`pnpm load-test` signs up synthetic users, shares documents between them, connects each one over the
real WebSocket, and has every client edit on a timer. A shared Yjs map is used as the signal: when a
client writes its entry, every other client records how long the change took to arrive (same machine,
so clocks agree). Every fourth edit also asks the server to confirm it is stored, giving the time to
become durable. A second scenario writes a large document, waits for the server to drop it from
memory, and times a new participant joining (a cold load from Postgres).

## Running it

```bash
# Terminal 1: the API, with limits relaxed (many sign-ups from one address) and fast eviction
RATE_LIMIT_SCALE=1000 COLLAB_EVICT_DELAY_MS=200 pnpm --filter @collab/api start

# Terminal 2
pnpm load-test -- --docs 3 --users 5 --seconds 30 --interval 250 --large-kb 2048
```

Options: `--base`, `--origin` (must equal the API's `WEB_ORIGIN`), `--docs`, `--users` (collaborators per
document), `--seconds`, `--interval` (ms between edits per client), `--large-kb`, `--evict-wait`.
Results are printed and written to `load-test-<run id>.json`.

For the PRD's headline case use `--docs 1 --users 10`. For the capacity case use `--docs 50 --users 2`.

## Results

Record the machine (CPU, memory, Node version, whether Postgres and Redis ran in Docker) with each run.

| Scenario                     | Clients | Edits/s          | Deliveries/s | Propagation p50 / p95 / p99 | Time to durable p50 / p95 | Dropped |
| ---------------------------- | ------- | ---------------- | ------------ | --------------------------- | ------------------------- | ------- |
| 1 document, 5 editors        | 5       | not yet measured |              |                             |                           |         |
| 1 document, 10 editors       | 10      | not yet measured |              |                             |                           |         |
| 50 documents, 2 editors each | 100     | not yet measured |              |                             |                           |         |

| Large document | Size  | Write and persist | New participant synced (cold) |
| -------------- | ----- | ----------------- | ----------------------------- |
| Plain text     | 2 MB  | not yet measured  | not yet measured              |
| Plain text     | 10 MB | not yet measured  | not yet measured              |

## Reading the results

- **Propagation latency** is the user-visible number: how long until a collaborator sees an edit.
- **Time to durable** includes the 500 ms write batching window, so values near that are expected.
- **Dropped connections** should be zero. A non-zero value usually means the message budget or the
  connection cap was hit; check the API log.
- The text-based large document is a stand-in for a long document. Real rich text has more structure
  (nodes and marks) per character, so treat these figures as a lower bound on load time.
