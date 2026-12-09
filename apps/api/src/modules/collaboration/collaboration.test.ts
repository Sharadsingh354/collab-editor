import request from 'supertest';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema, ticketResponseSchema } from '@collab/shared';
import { TestClient, until } from '../../../test/collab-client';
import {
  createTestContext,
  grantRole,
  listen,
  signUp,
  type TestContext,
  type TestUser,
} from '../../../test/helpers';
import { createInProcessBus } from './bus';
import { createMemoryTicketStore } from './ticket-store';
import { createUpdatesRepository, type UpdatesRepository } from './updates.repository';

const ctx = createTestContext();
let server: Awaited<ReturnType<typeof listen>>;
let ada: TestUser;
let grace: TestUser;
let clients: TestClient[] = [];
const extraCleanups: Array<() => Promise<void>> = [];

beforeEach(async () => {
  await ctx.reset();
  server = await listen(ctx);
  ada = await signUp(ctx.app, 'ada@example.com', 'Ada Lovelace');
  grace = await signUp(ctx.app, 'grace@example.com', 'Grace Hopper');
});

// afterEach(async () => {
//   for (const client of clients) client.dispose();
//   clients = [];
//   await server.close();
//   for (const cleanup of extraCleanups.splice(0)) await cleanup();
// });

afterEach(async () => {
  for (const client of clients) client.dispose();
  clients = [];
  await server.close();
  for (const cleanup of extraCleanups.splice(0)) await cleanup();

  // Let every open document finish saving and close BEFORE the next test's beforeEach wipes the
  // database. A session whose document has been deleted can never save, so it would stay open
  // forever and make later "wait for sessions to close" checks time out.
  await until(() => ctx.collaboration.hub.openDocuments === 0, {
    label: 'sessions closing after the test',
  });
});

afterAll(() => ctx.close());

// ---- helpers --------------------------------------------------------------------------------

async function createDocument(as: TestUser, title = 'Shared notes'): Promise<string> {
  const res = await request(ctx.app)
    .post('/api/documents')
    .set('Cookie', as.cookie)
    .send({ title });
  return res.body.document.id as string;
}

async function ticketFor(
  as: TestUser,
  documentId: string,
  app: TestContext['app'] = ctx.app,
): Promise<string> {
  const res = await request(app)
    .post(`/api/documents/${documentId}/ticket`)
    .set('Cookie', as.cookie);
  expect(res.status).toBe(200);
  return ticketResponseSchema.parse(res.body).ticket;
}

function track(client: TestClient): TestClient {
  clients.push(client);
  return client;
}

async function join(
  as: TestUser,
  documentId: string,
  { port = server.port, app = ctx.app }: { port?: number; app?: TestContext['app'] } = {},
): Promise<TestClient> {
  const client = track(new TestClient());
  client.open(
    `ws://127.0.0.1:${port}/collaboration/${documentId}?ticket=${await ticketFor(as, documentId, app)}`,
  );
  await until(() => client.synced, { label: 'initial sync' });
  return client;
}

const rowCount = async (documentId: string) =>
  Number(
    (
      await ctx.pool.query('SELECT count(*) FROM document_updates WHERE document_id = $1', [
        documentId,
      ])
    ).rows[0].count,
  );

/** Rebuilds a document's text from what is stored in the database. */
async function storedText(documentId: string): Promise<string> {
  const { rows } = await ctx.pool.query(
    'SELECT update FROM document_updates WHERE document_id = $1 ORDER BY id',
    [documentId],
  );
  const doc = new Y.Doc();
  for (const row of rows) Y.applyUpdate(doc, new Uint8Array(row.update));
  const text = doc.getText('content').toString();
  doc.destroy();
  return text;
}

// ---- tickets and access ---------------------------------------------------------------------

describe('POST /api/documents/:documentId/ticket', () => {
  it('issues a ticket to someone who can read the document', async () => {
    const id = await createDocument(ada);
    const res = await request(ctx.app)
      .post(`/api/documents/${id}/ticket`)
      .set('Cookie', ada.cookie);
    expect(res.status).toBe(200);
    expect(ticketResponseSchema.parse(res.body).expiresInSeconds).toBe(30);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('requires a session', async () => {
    const id = await createDocument(ada);
    expect((await request(ctx.app).post(`/api/documents/${id}/ticket`)).status).toBe(401);
  });

  it('answers 404 for someone with no access and for unknown documents', async () => {
    const id = await createDocument(ada);
    const stranger = await request(ctx.app)
      .post(`/api/documents/${id}/ticket`)
      .set('Cookie', grace.cookie);
    expect(stranger.status).toBe(404);
    expect(apiErrorSchema.parse(stranger.body).code).toBe('NOT_FOUND');

    const missing = '00000000-0000-4000-8000-000000000000';
    expect(
      (await request(ctx.app).post(`/api/documents/${missing}/ticket`).set('Cookie', ada.cookie))
        .status,
    ).toBe(404);
  });
});

describe('connecting', () => {
  it('closes a connection that has no ticket, with the unauthenticated code', async () => {
    const id = await createDocument(ada);
    const client = track(new TestClient());
    client.open(`ws://127.0.0.1:${server.port}/collaboration/${id}`);
    await until(() => client.closed !== undefined, { label: 'close' });
    expect(client.closed?.code).toBe(4401);
  });

  it('accepts each ticket only once', async () => {
    const id = await createDocument(ada);
    const ticket = await ticketFor(ada, id);
    const url = `ws://127.0.0.1:${server.port}/collaboration/${id}?ticket=${ticket}`;

    const first = track(new TestClient());
    first.open(url);
    await until(() => first.synced, { label: 'first sync' });

    const replay = track(new TestClient());
    replay.open(url);
    await until(() => replay.closed !== undefined, { label: 'replay close' });
    expect(replay.closed?.code).toBe(4401);
  });

  it('rejects a ticket used for a different document', async () => {
    const a = await createDocument(ada, 'A');
    const b = await createDocument(ada, 'B');
    const client = track(new TestClient());
    client.open(
      `ws://127.0.0.1:${server.port}/collaboration/${b}?ticket=${await ticketFor(ada, a)}`,
    );
    await until(() => client.closed !== undefined, { label: 'close' });
    expect(client.closed?.code).toBe(4401);
  });

  it('rechecks access at connect time: a ticket does not outlive revoked permission', async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const ticket = await ticketFor(grace, id);
    await ctx.pool.query(
      'DELETE FROM document_permissions WHERE document_id = $1 AND user_id = $2',
      [id, grace.user.id],
    );

    const client = track(new TestClient());
    client.open(`ws://127.0.0.1:${server.port}/collaboration/${id}?ticket=${ticket}`);
    await until(() => client.closed !== undefined, { label: 'close' });
    expect(client.closed?.code).toBe(4403);
  });

  it('refuses a handshake from another origin', async () => {
    const id = await createDocument(ada);
    const status = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/collaboration/${id}?ticket=x`, {
        headers: { Origin: 'https://evil.example' },
      });
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('open', () => reject(new Error('connected from a foreign origin')));
      ws.on('error', () => {});
    });
    expect(status).toBe(403);
  });
});

// ---- real-time sync -------------------------------------------------------------------------

describe('real-time editing', () => {
  it("shows one participant's edit to another", async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const a = await join(ada, id);
    const b = await join(grace, id);

    a.text.insert(0, 'Hello from Ada');
    await until(() => b.text.toString() === 'Hello from Ada', { label: 'edit reaching B' });
  });

  it('merges simultaneous edits without losing either', async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const a = await join(ada, id);
    const b = await join(grace, id);

    a.text.insert(0, 'AAA');
    b.text.insert(0, 'BBB');

    await until(() => a.text.length === 6 && a.text.toString() === b.text.toString(), {
      label: 'convergence',
    });
    expect(a.text.toString()).toContain('AAA');
    expect(a.text.toString()).toContain('BBB');
  });

  it('gives a late joiner the full current document', async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'viewer');
    const a = await join(ada, id);
    a.text.insert(0, 'Already written');
    await a.save();

    const late = await join(grace, id);
    await until(() => late.text.toString() === 'Already written', { label: 'late join content' });
  });

  it('merges edits made while a client was disconnected', async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const a = await join(ada, id);
    const b = await join(grace, id);
    a.text.insert(0, 'start. ');
    await until(() => b.text.toString() === 'start. ', { label: 'initial edit' });

    a.disconnect();
    await until(() => a.closed !== undefined, { label: 'A closing' });
    a.text.insert(a.text.length, 'offline edit. ');
    b.text.insert(b.text.length, 'online edit.');

    a.open(`ws://127.0.0.1:${server.port}/collaboration/${id}?ticket=${await ticketFor(ada, id)}`);
    await until(() => a.synced, { label: 'resync' });
    await until(() => a.text.toString() === b.text.toString(), {
      label: 'convergence after reconnect',
    });
    expect(a.text.toString()).toContain('offline edit.');
    expect(a.text.toString()).toContain('online edit.');
  });

  it("removes a participant's presence when they leave", async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const a = await join(ada, id);
    const b = await join(grace, id);

    a.awareness.setLocalStateField('cursor', null);
    await until(() => b.awareness.getStates().has(a.doc.clientID), { label: 'presence appearing' });

    a.disconnect();
    await until(() => !b.awareness.getStates().has(a.doc.clientID), {
      label: 'presence disappearing',
    });
  });
});

// ---- security -------------------------------------------------------------------------------

describe('enforcement on the socket', () => {
  it('discards edits from a viewer', async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'viewer');
    const editor = await join(ada, id);
    const viewer = await join(grace, id);

    editor.text.insert(0, 'legit');
    await until(() => viewer.text.toString() === 'legit', { label: 'viewer reads' });

    // The viewer's own client happily sends an edit; the server must not apply it.
    viewer.text.insert(0, 'FORGED ');
    await viewer.save();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(editor.text.toString()).toBe('legit');

    editor.disconnect();
    viewer.disconnect();
    await until(() => ctx.collaboration.hub.openDocuments === 0, { label: 'session eviction' });
    const fresh = await join(ada, id);
    await until(() => fresh.synced, { label: 'fresh sync' });
    expect(fresh.text.toString()).toBe('legit');
  });

  it('replaces a spoofed identity in presence with the real one', async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const a = await join(ada, id);
    const b = await join(grace, id);

    a.awareness.setLocalState({
      user: { id: grace.user.id, name: 'Totally Grace', color: '#000000', avatarUrl: null },
      cursor: null,
      injected: '<script>',
    });

    await until(() => b.awareness.getStates().has(a.doc.clientID), { label: 'presence' });
    const seen = b.awareness.getStates().get(a.doc.clientID) as {
      user: { id: string; name: string };
      injected?: string;
    };
    expect(seen.user.id).toBe(ada.user.id);
    expect(seen.user.name).toBe('Ada Lovelace');
    expect(seen.injected).toBeUndefined();
  });

  it('disconnects a user when their access is revoked', async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const a = await join(ada, id);
    const g = await join(grace, id);

    await ctx.collaboration.revoke(id, grace.user.id);
    await until(() => g.closed !== undefined, { label: 'revoked socket closing' });
    expect(g.closed?.code).toBe(4403);
    expect(a.closed).toBeUndefined(); // other participants are unaffected
  });

  it('disconnects everyone when the document is deleted', async () => {
    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const g = await join(grace, id);

    const res = await request(ctx.app).delete(`/api/documents/${id}`).set('Cookie', ada.cookie);
    expect(res.status).toBe(204);
    await until(() => g.closed !== undefined, { label: 'socket closing after delete' });
    expect(g.closed?.code).toBe(4403);
  });
});

// ---- persistence ----------------------------------------------------------------------------

describe('persistence', () => {
  it('has stored an edit by the time the save is acknowledged', async () => {
    const id = await createDocument(ada);
    const a = await join(ada, id);

    a.text.insert(0, 'durable');
    await a.save();
    expect(await storedText(id)).toBe('durable');
  });

  it('recovers the document after the server restarts', async () => {
    const id = await createDocument(ada);

    // The first server instance is separate from the shared one so it can be shut down for real.
    const first = createTestContext();
    const firstServer = await listen(first);
    const a = await join(ada, id, { port: firstServer.port, app: first.app });
    a.text.insert(0, 'survives a restart');
    await a.save();
    a.dispose();
    await first.close();
    await firstServer.close();

    // A fresh server on the same database knows nothing but what was stored.
    const restarted = createTestContext();
    extraCleanups.push(() => restarted.close());
    const restartedServer = await listen(restarted);
    extraCleanups.push(() => restartedServer.close());

    const b = await join(ada, id, { port: restartedServer.port, app: restarted.app });
    await until(() => b.text.toString() === 'survives a restart', {
      label: 'content after restart',
    });
  });

  it("updates the document's last-modified time when its content changes", async () => {
    const id = await createDocument(ada);
    const before = (await ctx.pool.query('SELECT updated_at FROM documents WHERE id = $1', [id]))
      .rows[0].updated_at as Date;
    await new Promise((resolve) => setTimeout(resolve, 20));

    const a = await join(ada, id);
    a.text.insert(0, 'edit');
    await a.save();

    const after = (await ctx.pool.query('SELECT updated_at FROM documents WHERE id = $1', [id]))
      .rows[0].updated_at as Date;
    expect(after.getTime()).toBeGreaterThan(before.getTime());
  });

  it('compacts the update log without changing the document', async () => {
    const id = await createDocument(ada);
    const a = await join(ada, id);

    let expected = '';
    for (let i = 0; i < 12; i++) {
      const word = `w${i} `;
      a.text.insert(a.text.length, word);
      expected += word;
      await a.save(); // each acknowledged save is its own database row
    }

    await until(async () => (await rowCount(id)) < 12, { label: 'compaction', timeoutMs: 5_000 });
    expect(await storedText(id)).toBe(expected);

    // Leave, let the server drop the document, and load it again from the compacted rows.
    a.disconnect();
    await until(() => ctx.collaboration.hub.openDocuments === 0, { label: 'session eviction' });
    const again = await join(ada, id);
    await until(() => again.text.toString() === expected, { label: 'content after compaction' });
  });

  it('keeps edits when the database fails, tells clients, and saves once it recovers', async () => {
    let failing = false;
    const real = createUpdatesRepository(ctx.db);
    const flaky: UpdatesRepository = {
      ...real,
      append: async (...args) => {
        if (failing) throw new Error('database unavailable');
        return real.append(...args);
      },
    };
    const flakyCtx = createTestContext({ updates: flaky });
    extraCleanups.push(() => flakyCtx.close());
    const flakyServer = await listen(flakyCtx);
    extraCleanups.push(() => flakyServer.close());

    const id = await createDocument(ada);
    const a = await join(ada, id, { port: flakyServer.port, app: flakyCtx.app });

    failing = true;
    a.text.insert(0, 'written during an outage');
    const saved = a.save();
    await until(() => a.failedNotices > 0, { label: 'failure notice' });

    failing = false;
    await saved; // acknowledged only after the retry succeeded
    expect(await storedText(id)).toBe('written during an outage');
  });
});

// ---- several server instances ---------------------------------------------------------------

describe('two server instances', () => {
  it('keep participants in sync through the bus', async () => {
    const bus = createInProcessBus();
    const tickets = createMemoryTicketStore();
    const one = createTestContext({ bus, tickets });
    const two = createTestContext({ bus, tickets });
    extraCleanups.push(
      () => one.close(),
      () => two.close(),
    );
    const serverOne = await listen(one);
    const serverTwo = await listen(two);
    extraCleanups.push(
      () => serverOne.close(),
      () => serverTwo.close(),
    );

    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');

    const a = await join(ada, id, { port: serverOne.port, app: one.app });
    const g = await join(grace, id, { port: serverTwo.port, app: two.app });

    a.text.insert(0, 'from instance one. ');
    await until(() => g.text.toString() === 'from instance one. ', { label: 'one -> two' });
    g.text.insert(g.text.length, 'from instance two.');
    await until(() => a.text.toString() === 'from instance one. from instance two.', {
      label: 'two -> one',
    });
  });
});

// ---- abuse limits ---------------------------------------------------------------------------

describe('limits on a single connection', () => {
  it('closes a connection that floods the server with messages', async () => {
    const limited = createTestContext({
      hubOptions: { messageRatePerSecond: 5, messageBurst: 10 },
    });
    extraCleanups.push(() => limited.close());
    const limitedServer = await listen(limited);
    extraCleanups.push(() => limitedServer.close());

    const id = await createDocument(ada);
    const client = track(new TestClient());
    client.open(
      `ws://127.0.0.1:${limitedServer.port}/collaboration/${id}?ticket=${await ticketFor(ada, id, limited.app)}`,
    );
    await until(() => client.synced, { label: 'sync' });

    for (let i = 0; i < 100; i++) client.sendRaw(Uint8Array.of(99)); // an unknown message type
    await until(() => client.closed !== undefined, { label: 'flooding client being closed' });
    expect(client.closed?.code).toBe(1008);
  });

  it('turns away a participant once a document is full', async () => {
    const small = createTestContext({ hubOptions: { maxConnectionsPerDocument: 2 } });
    extraCleanups.push(() => small.close());
    const smallServer = await listen(small);
    extraCleanups.push(() => smallServer.close());

    const id = await createDocument(ada);
    await grantRole(ctx.pool, id, grace.user.id, 'editor');
    const first = await join(ada, id, { port: smallServer.port, app: small.app });
    const second = await join(grace, id, { port: smallServer.port, app: small.app });
    expect(first.synced && second.synced).toBe(true);

    const third = track(new TestClient());
    third.open(
      `ws://127.0.0.1:${smallServer.port}/collaboration/${id}?ticket=${await ticketFor(ada, id, small.app)}`,
    );
    await until(() => third.closed !== undefined, { label: 'third participant being refused' });
    expect(third.closed?.code).toBe(1013);
    expect(first.closed).toBeUndefined();
  });
});
