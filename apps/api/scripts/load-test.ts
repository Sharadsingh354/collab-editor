/**
 * Load test for real-time collaboration. Run against a started API (and its Postgres and Redis):
 *
 *   pnpm --filter @collab/api load-test -- --docs 3 --users 5 --seconds 20
 *
 * The API must have been started with RATE_LIMIT_SCALE=1000 (many sign-ups come from one IP) and
 * a WEB_ORIGIN equal to --origin. For a cold large-document load also start it with
 * COLLAB_EVICT_DELAY_MS=200, so the document is dropped from memory and read back from Postgres.
 */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { COLLAB_MESSAGE } from '@collab/shared';
import { formatSummary, summarize } from '../src/lib/stats';

// ---- options ----------------------------------------------------------------------------------

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? (process.argv[index + 1] as string) : fallback;
}

const BASE = option('base', 'http://localhost:4000');
const ORIGIN = option('origin', 'http://localhost:5173');
const DOCS = Number(option('docs', '3'));
const USERS_PER_DOC = Number(option('users', '5'));
const SECONDS = Number(option('seconds', '20'));
const EDIT_INTERVAL_MS = Number(option('interval', '250'));
const LARGE_KB = Number(option('large-kb', '1024'));
const EVICT_WAIT_MS = Number(option('evict-wait', '2000'));
const RUN_ID = randomBytes(4).toString('hex');

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- HTTP helpers -----------------------------------------------------------------------------

interface Account {
  cookie: string;
  id: string;
  email: string;
}

async function api(path: string, init: RequestInit & { cookie?: string } = {}): Promise<Response> {
  const { cookie, ...rest } = init;
  return fetch(`${BASE}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...rest.headers,
    },
  });
}

async function register(label: string): Promise<Account> {
  const email = `load-${RUN_ID}-${label}@example.com`;
  const res = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, displayName: `Load ${label}`, password: 'load-test-password' }),
  });
  if (res.status !== 201)
    throw new Error(`register ${label} failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  const body = (await res.json()) as { user: { id: string } };
  return { cookie, id: body.user.id, email };
}

async function createDocument(owner: Account, title: string): Promise<string> {
  const res = await api('/api/documents', {
    method: 'POST',
    cookie: owner.cookie,
    body: JSON.stringify({ title }),
  });
  return ((await res.json()) as { document: { id: string } }).document.id;
}

async function share(owner: Account, documentId: string, email: string): Promise<void> {
  const res = await api(`/api/documents/${documentId}/share`, {
    method: 'POST',
    cookie: owner.cookie,
    body: JSON.stringify({ email, role: 'editor' }),
  });
  if (res.status !== 201) throw new Error(`share failed: ${res.status}`);
}

async function ticket(account: Account, documentId: string): Promise<string> {
  const res = await api(`/api/documents/${documentId}/ticket`, {
    method: 'POST',
    cookie: account.cookie,
  });
  if (res.status !== 200) throw new Error(`ticket failed: ${res.status}`);
  return ((await res.json()) as { ticket: string }).ticket;
}

// ---- a synthetic collaborator -----------------------------------------------------------------

class LoadClient {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly pings = this.doc.getMap<{ seq: number; sentAt: number }>('loadtest');
  readonly latencies: number[] = [];
  readonly saveLatencies: number[] = [];
  edits = 0;
  received = 0;
  closedUnexpectedly = false;
  syncedAt = 0;
  openedAt = 0;

  private ws!: WebSocket;
  private seq = 0;
  private saveSeq = 0;
  private pendingSaves = new Map<number, number>();
  private editTimer: NodeJS.Timeout | undefined;

  constructor(private readonly label: string) {
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
      syncProtocol.writeUpdate(encoder, update);
      this.send(encoding.toUint8Array(encoder));
    });

    this.pings.observe((event) => {
      for (const key of event.keysChanged) {
        if (key === this.label) continue; // our own edit
        const entry = this.pings.get(key);
        if (!entry) continue;
        this.received += 1;
        this.latencies.push(Date.now() - entry.sentAt);
      }
    });
  }

  async connect(url: string): Promise<void> {
    this.openedAt = Date.now();
    this.ws = new WebSocket(url, { headers: { Origin: ORIGIN } });
    this.ws.on('message', (data: Buffer) => this.onMessage(new Uint8Array(data)));
    this.ws.on('close', () => {
      if (this.editTimer) this.closedUnexpectedly = true;
    });
    this.ws.on('error', () => undefined);

    await new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
        syncProtocol.writeSyncStep1(encoder, this.doc);
        this.send(encoding.toUint8Array(encoder));
        resolve();
      });
      this.ws.once('error', reject);
    });
    while (!this.syncedAt) await sleep(5);
  }

  startEditing(intervalMs: number): void {
    this.editTimer = setInterval(() => {
      this.seq += 1;
      this.edits += 1;
      this.pings.set(this.label, { seq: this.seq, sentAt: Date.now() });
      if (this.edits % 4 === 0) this.requestSave(); // measure time-to-durable on every 4th edit
    }, intervalMs);
  }

  stopEditing(): void {
    if (this.editTimer) clearInterval(this.editTimer);
    this.editTimer = undefined;
  }

  requestSave(): Promise<void> {
    const seq = ++this.saveSeq;
    this.pendingSaves.set(seq, Date.now());
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, COLLAB_MESSAGE.saveRequest);
    encoding.writeVarUint(encoder, seq);
    this.send(encoding.toUint8Array(encoder));
    return new Promise((resolve) => {
      const poll = setInterval(() => {
        if (!this.pendingSaves.has(seq)) {
          clearInterval(poll);
          resolve();
        }
      }, 5);
    });
  }

  close(): void {
    this.stopEditing();
    this.ws?.close();
    this.awareness.destroy();
  }

  private send(message: Uint8Array): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(message);
  }

  private onMessage(bytes: Uint8Array): void {
    const decoder = decoding.createDecoder(bytes);
    const type = decoding.readVarUint(decoder);
    if (type === COLLAB_MESSAGE.sync) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
      const syncType = syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
      if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder));
      if (syncType === syncProtocol.messageYjsSyncStep2 && !this.syncedAt)
        this.syncedAt = Date.now();
    } else if (type === COLLAB_MESSAGE.awareness) {
      awarenessProtocol.applyAwarenessUpdate(
        this.awareness,
        decoding.readVarUint8Array(decoder),
        this,
      );
    } else if (type === COLLAB_MESSAGE.saveAck) {
      const seq = decoding.readVarUint(decoder);
      const sentAt = this.pendingSaves.get(seq);
      if (sentAt !== undefined) {
        this.saveLatencies.push(Date.now() - sentAt);
        this.pendingSaves.delete(seq);
      }
    }
  }
}

const socketUrl = (documentId: string, ticketValue: string) =>
  `${BASE.replace(/^http/, 'ws')}/collaboration/${documentId}?ticket=${ticketValue}`;

// ---- scenarios --------------------------------------------------------------------------------

async function collaborationLoad() {
  console.log(`Preparing ${DOCS} documents with ${USERS_PER_DOC} collaborators each...`);
  const clients: LoadClient[] = [];

  for (let d = 0; d < DOCS; d++) {
    const owner = await register(`d${d}-u0`);
    const documentId = await createDocument(owner, `Load test ${RUN_ID} #${d}`);
    const accounts = [owner];
    for (let u = 1; u < USERS_PER_DOC; u++) {
      const account = await register(`d${d}-u${u}`);
      await share(owner, documentId, account.email);
      accounts.push(account);
    }
    for (const [index, account] of accounts.entries()) {
      const client = new LoadClient(`d${d}-u${index}`);
      await client.connect(socketUrl(documentId, await ticket(account, documentId)));
      clients.push(client);
    }
  }

  console.log(
    `${clients.length} clients connected. Editing every ${EDIT_INTERVAL_MS} ms for ${SECONDS} s...`,
  );
  const started = Date.now();
  for (const client of clients) client.startEditing(EDIT_INTERVAL_MS);
  await sleep(SECONDS * 1000);
  for (const client of clients) client.stopEditing();
  await sleep(1500); // let in-flight updates land
  const elapsed = (Date.now() - started) / 1000;

  const latencies = clients.flatMap((c) => c.latencies);
  const saves = clients.flatMap((c) => c.saveLatencies);
  const edits = clients.reduce((sum, c) => sum + c.edits, 0);
  const deliveries = clients.reduce((sum, c) => sum + c.received, 0);
  const dropped = clients.filter((c) => c.closedUnexpectedly).length;
  clients.forEach((c) => c.close());

  const result = {
    clients: clients.length,
    documents: DOCS,
    clientsPerDocument: USERS_PER_DOC,
    seconds: Math.round(elapsed),
    edits,
    editsPerSecond: Number((edits / elapsed).toFixed(1)),
    deliveries,
    deliveriesPerSecond: Number((deliveries / elapsed).toFixed(1)),
    droppedConnections: dropped,
    propagationLatencyMs: summarize(latencies),
    timeToDurableMs: summarize(saves),
  };
  console.log(formatSummary('propagation latency', result.propagationLatencyMs));
  console.log(formatSummary('time to durable (save ack)', result.timeToDurableMs));
  console.log(
    `edits/s=${result.editsPerSecond} deliveries/s=${result.deliveriesPerSecond} dropped=${dropped}`,
  );
  return result;
}

async function largeDocument() {
  if (LARGE_KB <= 0) return undefined;
  console.log(`Large document: ${LARGE_KB} KB of text...`);
  const owner = await register('large');
  const documentId = await createDocument(owner, `Large ${RUN_ID}`);

  const writer = new LoadClient('large-writer');
  await writer.connect(socketUrl(documentId, await ticket(owner, documentId)));
  const bulk = writer.doc.getText('bulk');
  const chunk = 'The quick brown fox jumps over the lazy dog. '.repeat(1400).slice(0, 64 * 1024);
  const writeStarted = Date.now();
  for (let written = 0; written < LARGE_KB * 1024; written += chunk.length)
    bulk.insert(bulk.length, chunk);
  await writer.requestSave();
  const writeMs = Date.now() - writeStarted;
  writer.close();

  console.log(`Waiting ${EVICT_WAIT_MS} ms for the server to drop the document from memory...`);
  await sleep(EVICT_WAIT_MS);

  const reader = new LoadClient('large-reader');
  await reader.connect(socketUrl(documentId, await ticket(owner, documentId)));
  const loadMs = reader.syncedAt - reader.openedAt;
  const loadedBytes = reader.doc.getText('bulk').length;
  reader.close();

  const result = {
    kilobytes: LARGE_KB,
    writeAndPersistMs: writeMs,
    joinUntilSyncedMs: loadMs,
    charactersLoaded: loadedBytes,
  };
  console.log(
    `persist ${LARGE_KB} KB: ${writeMs} ms; new participant synced in ${loadMs} ms (${loadedBytes} chars)`,
  );
  return result;
}

const collaboration = await collaborationLoad();
const large = await largeDocument();
const output = { runId: RUN_ID, base: BASE, node: process.version, collaboration, large };
writeFileSync(`load-test-${RUN_ID}.json`, JSON.stringify(output, null, 2));
console.log(`Wrote load-test-${RUN_ID}.json`);
process.exit(0);
