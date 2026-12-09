import request from 'supertest';
import * as Y from 'yjs';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  versionDetailResponseSchema,
  versionListResponseSchema,
  type VersionSummary,
} from '@collab/shared';
import {
  addParagraph,
  contentOf,
  joinDocument,
  snapshotContent,
  until,
  type TestClient,
} from '../../../test/collab-client';
import { createTestContext, grantRole, listen, signUp, type TestUser } from '../../../test/helpers';
import { createVersionsRepository, type VersionsRepository } from './versions.repository';

const ctx = createTestContext();
let server: Awaited<ReturnType<typeof listen>>;
let ada: TestUser; // owner
let grace: TestUser; // editor
let vera: TestUser; // viewer
let clients: TestClient[] = [];
const cleanups: Array<() => Promise<void>> = [];

beforeEach(async () => {
  await ctx.reset();
  server = await listen(ctx);
  ada = await signUp(ctx.app, 'ada@example.com', 'Ada Lovelace');
  grace = await signUp(ctx.app, 'grace@example.com', 'Grace Hopper');
  vera = await signUp(ctx.app, 'vera@example.com', 'Vera Viewer');
});
afterEach(async () => {
  for (const client of clients) client.dispose();
  clients = [];
  await server.close();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
afterAll(() => ctx.close());

const api = () => request(ctx.app);

async function createDoc(): Promise<string> {
  const res = await api()
    .post('/api/documents')
    .set('Cookie', ada.cookie)
    .send({ title: 'History' });
  const id = res.body.document.id as string;
  await grantRole(ctx.pool, id, grace.user.id, 'editor');
  await grantRole(ctx.pool, id, vera.user.id, 'viewer');
  return id;
}

async function join(as: TestUser, id: string): Promise<TestClient> {
  const client = await joinDocument(ctx.app, server.port, as, id);
  clients.push(client);
  return client;
}

async function versionsOf(id: string, as: TestUser = ada): Promise<VersionSummary[]> {
  const res = await api().get(`/api/documents/${id}/versions`).set('Cookie', as.cookie);
  expect(res.status).toBe(200);
  return versionListResponseSchema.parse(res.body).versions;
}

const detailOf = (id: string, versionId: string, as: TestUser = ada) =>
  api().get(`/api/documents/${id}/versions/${versionId}`).set('Cookie', as.cookie);

const restore = (id: string, versionId: string, as: TestUser = ada) =>
  api().post(`/api/documents/${id}/versions/${versionId}/restore`).set('Cookie', as.cookie);

/** Writes a paragraph, waits until it is stored, then leaves, which snapshots the document. */
async function editAndLeave(as: TestUser, id: string, text: string): Promise<void> {
  const client = await join(as, id);
  addParagraph(client.doc, text);
  await client.save();
  client.disconnect();
  await until(() => ctx.collaboration.hub.openDocuments === 0, { label: 'session closing' });
}

async function storedContent(id: string): Promise<string> {
  const { rows } = await ctx.pool.query(
    'SELECT update FROM document_updates WHERE document_id = $1 ORDER BY id',
    [id],
  );
  const doc = new Y.Doc();
  for (const row of rows) Y.applyUpdate(doc, new Uint8Array(row.update));
  const content = contentOf(doc);
  doc.destroy();
  return content;
}

// ---- reading history ------------------------------------------------------------------------

describe('GET /api/documents/:id/versions', () => {
  it('is empty for a document nobody has edited', async () => {
    expect(await versionsOf(await createDoc())).toEqual([]);
  });

  it('is available to every role that can open the document, and to nobody else', async () => {
    const id = await createDoc();
    expect(
      (await api().get(`/api/documents/${id}/versions`).set('Cookie', vera.cookie)).status,
    ).toBe(200);
    expect(
      (await api().get(`/api/documents/${id}/versions`).set('Cookie', grace.cookie)).status,
    ).toBe(200);

    const stranger = await signUp(ctx.app, 'eve@example.com', 'Eve');
    const res = await api().get(`/api/documents/${id}/versions`).set('Cookie', stranger.cookie);
    expect(res.status).toBe(404);
    expect((await api().get(`/api/documents/${id}/versions`)).status).toBe(401);
  });
});

// ---- automatic versions ---------------------------------------------------------------------

describe('automatic versions', () => {
  it('are taken when the last person leaves, and credit the last editor', async () => {
    const id = await createDoc();
    await editAndLeave(grace, id, 'first draft');

    const [version, ...rest] = await versionsOf(id);
    expect(rest).toEqual([]);
    expect(version?.reason).toBe('auto');
    expect(version?.author).toEqual({ id: grace.user.id, displayName: 'Grace Hopper' });
    expect(version?.restoredFromId).toBeNull();
  });

  it('are not repeated when nothing changed', async () => {
    const id = await createDoc();
    await editAndLeave(ada, id, 'only edit');
    expect(await versionsOf(id)).toHaveLength(1);

    // Opening and leaving without typing adds nothing.
    const reader = await join(ada, id);
    reader.disconnect();
    await until(() => ctx.collaboration.hub.openDocuments === 0, { label: 'session closing' });
    expect(await versionsOf(id)).toHaveLength(1);
  });

  it('are taken after enough changes, without anyone leaving', async () => {
    const id = await createDoc();
    const a = await join(ada, id);
    for (let i = 0; i < 5; i++) {
      addParagraph(a.doc, `change ${i}`);
      await a.save();
    }
    await until(async () => (await versionsOf(id)).length > 0, { label: 'threshold version' });
    expect(a.closed).toBeUndefined(); // still connected
  });

  it('are taken after enough time has passed since the last one', async () => {
    const timed = createTestContext({
      hubOptions: { versionIntervalMs: 30, versionUpdateThreshold: 1_000 },
    });
    cleanups.push(() => timed.close());
    const timedServer = await listen(timed);
    cleanups.push(() => timedServer.close());

    const id = await createDoc();
    const client = await joinDocument(timed.app, timedServer.port, ada, id);
    clients.push(client);
    addParagraph(client.doc, 'timed');
    await client.save();

    await until(async () => (await versionsOf(id)).length > 0, { label: 'timed version' });
    expect(client.closed).toBeUndefined();
  });
});

describe('GET /api/documents/:id/versions/:versionId', () => {
  it("returns a snapshot that rebuilds that version's content", async () => {
    const id = await createDoc();
    await editAndLeave(ada, id, 'saved text');
    const [version] = await versionsOf(id);

    const res = await detailOf(id, version!.id, vera); // viewers may preview
    expect(res.status).toBe(200);
    const detail = versionDetailResponseSchema.parse(res.body);
    expect(snapshotContent(detail.snapshot)).toBe('<paragraph>saved text</paragraph>');
  });

  it("answers 404 for another document's version, unknown ids and malformed ids", async () => {
    const id = await createDoc();
    const other = await createDoc();
    await editAndLeave(ada, other, 'elsewhere');
    const [foreign] = await versionsOf(other);

    expect((await detailOf(id, foreign!.id)).status).toBe(404);
    expect((await detailOf(id, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await detailOf(id, 'not-a-uuid')).status).toBe(404);
    expect(apiErrorSchema.parse((await detailOf(id, 'not-a-uuid')).body).code).toBe('NOT_FOUND');
  });
});

// ---- restoring ------------------------------------------------------------------------------

describe('POST /api/documents/:id/versions/:versionId/restore', () => {
  it('brings the old content back for everyone connected, and saves it', async () => {
    const id = await createDoc();
    await editAndLeave(ada, id, 'version one');
    const [original] = await versionsOf(id);

    const a = await join(ada, id);
    const g = await join(grace, id);
    addParagraph(a.doc, 'version two');
    await until(() => contentOf(g.doc).includes('version two'), { label: 'edit reaching Grace' });

    const res = await restore(id, original!.id, grace);
    expect(res.status).toBe(200);

    // Both connected people see the old content right away...
    const expected = '<paragraph>version one</paragraph>';
    await until(() => contentOf(a.doc) === expected && contentOf(g.doc) === expected, {
      label: 'restored content reaching everyone',
    });
    // ...and it was stored before the request returned.
    expect(await storedContent(id)).toBe(expected);
  });

  it('keeps what was on the page in a version first, and records the restore', async () => {
    const id = await createDoc();
    await editAndLeave(ada, id, 'version one');
    const [original] = await versionsOf(id);

    const a = await join(ada, id);
    const g = await join(grace, id);
    addParagraph(a.doc, 'typed just before');
    await until(() => contentOf(g.doc).includes('typed just before'), {
      label: 'edit reaching Grace',
    });

    const res = await restore(id, original!.id, grace);
    const restored = res.body.version as VersionSummary;
    expect(restored.reason).toBe('restored');
    expect(restored.restoredFromId).toBe(original!.id);
    expect(restored.author?.id).toBe(grace.user.id);

    const history = await versionsOf(id);
    expect(history.map((v) => v.reason).slice(0, 2)).toEqual(['restored', 'before_restore']);

    // The "before restore" version holds everything that was on the page, including the edit
    // made a moment earlier, so restoring cannot silently throw anyone's work away.
    const before = history.find((v) => v.reason === 'before_restore')!;
    expect(before.author?.id).toBe(grace.user.id);
    const detail = versionDetailResponseSchema.parse((await detailOf(id, before.id)).body);
    expect(snapshotContent(detail.snapshot)).toBe(
      '<paragraph>version one</paragraph><paragraph>typed just before</paragraph>',
    );
  });

  it('can itself be undone by restoring the "before restore" version', async () => {
    const id = await createDoc();
    await editAndLeave(ada, id, 'old');
    const [original] = await versionsOf(id);
    const a = await join(ada, id);
    addParagraph(a.doc, 'new work');
    await a.save();

    await restore(id, original!.id);
    await until(() => contentOf(a.doc) === '<paragraph>old</paragraph>', {
      label: 'restore applied',
    });

    const before = (await versionsOf(id)).find((v) => v.reason === 'before_restore')!;
    await restore(id, before.id);
    await until(
      () => contentOf(a.doc) === '<paragraph>old</paragraph><paragraph>new work</paragraph>',
      { label: 'undo of the restore' },
    );
  });

  it('leaves editing working afterwards', async () => {
    const id = await createDoc();
    await editAndLeave(ada, id, 'old');
    const [original] = await versionsOf(id);
    const a = await join(ada, id);
    const g = await join(grace, id);
    addParagraph(a.doc, 'to be replaced');
    await a.save();

    await restore(id, original!.id);
    await until(() => contentOf(g.doc) === '<paragraph>old</paragraph>', {
      label: 'restore applied',
    });

    addParagraph(g.doc, 'after the restore');
    await g.save();
    const expected = '<paragraph>old</paragraph><paragraph>after the restore</paragraph>';
    await until(() => contentOf(a.doc) === expected, { label: 'new edit reaching Ada' });
    expect(await storedContent(id)).toBe(expected);
  });

  it('works on a document nobody has open', async () => {
    const id = await createDoc();
    await editAndLeave(ada, id, 'closed doc');
    const [original] = await versionsOf(id);
    await editAndLeave(ada, id, 'second edit');

    expect((await restore(id, original!.id)).status).toBe(200);
    expect(await storedContent(id)).toBe('<paragraph>closed doc</paragraph>');
    await until(() => ctx.collaboration.hub.openDocuments === 0, { label: 'session closing' });
  });

  it('is allowed for owners and editors, forbidden for viewers, hidden from strangers', async () => {
    const id = await createDoc();
    await editAndLeave(ada, id, 'content');
    const [version] = await versionsOf(id);

    expect((await restore(id, version!.id, vera)).status).toBe(403);
    expect((await restore(id, version!.id, grace)).status).toBe(200);
    expect((await restore(id, version!.id, ada)).status).toBe(200);

    const stranger = await signUp(ctx.app, 'eve@example.com', 'Eve');
    expect((await restore(id, version!.id, stranger)).status).toBe(404);
    expect((await api().post(`/api/documents/${id}/versions/${version!.id}/restore`)).status).toBe(
      401,
    );
  });

  it('refuses versions of other documents, unknown ids and malformed ids', async () => {
    const id = await createDoc();
    const other = await createDoc();
    await editAndLeave(ada, other, 'other');
    const [foreign] = await versionsOf(other);

    expect((await restore(id, foreign!.id)).status).toBe(404);
    expect((await restore(id, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await restore(id, 'nope')).status).toBe(404);
  });

  it('changes nothing if the safety copy cannot be stored', async () => {
    const real = createVersionsRepository(ctx.db);
    let failing = false;
    const flaky: VersionsRepository = {
      ...real,
      createRestorePair: async (...args) => {
        if (failing) throw new Error('database unavailable');
        return real.createRestorePair(...args);
      },
    };
    const flakyCtx = createTestContext({ versions: flaky });
    cleanups.push(() => flakyCtx.close());
    const flakyServer = await listen(flakyCtx);
    cleanups.push(() => flakyServer.close());

    const id = await createDoc();
    await editAndLeave(ada, id, 'original');
    const [version] = await versionsOf(id);

    const a = await joinDocument(flakyCtx.app, flakyServer.port, ada, id);
    clients.push(a);
    addParagraph(a.doc, 'must survive');
    await a.save();
    const before = contentOf(a.doc);

    failing = true;
    const res = await request(flakyCtx.app)
      .post(`/api/documents/${id}/versions/${version!.id}/restore`)
      .set('Cookie', ada.cookie);
    expect(res.status).toBe(500);

    await a.save();
    expect(contentOf(a.doc)).toBe(before);
    expect(await storedContent(id)).toBe(before);
    expect((await versionsOf(id)).some((v) => v.reason === 'before_restore')).toBe(false);
  });
});
