import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema, documentListResponseSchema, documentSchema, ROLES } from '@collab/shared';
import { documentRole } from '@/db/schema';
import { createTestContext, grantRole, signUp, type TestUser } from '../../../test/helpers';

// A controllable clock gives every document a distinct, predictable updatedAt.
let current = new Date('2026-03-01T09:00:00.000Z');
const tick = (minutes = 1) => {
  current = new Date(current.getTime() + minutes * 60_000);
};
const ctx = createTestContext({ now: () => current });

let ada: TestUser;
let grace: TestUser;

beforeEach(async () => {
  current = new Date('2026-03-01T09:00:00.000Z');
  await ctx.reset();
  ada = await signUp(ctx.app, 'ada@example.com', 'Ada Lovelace');
  grace = await signUp(ctx.app, 'grace@example.com', 'Grace Hopper');
});
afterAll(() => ctx.close());

const api = () => request(ctx.app);

async function createDoc(as: TestUser, title?: string) {
  const res = await api()
    .post('/api/documents')
    .set('Cookie', as.cookie)
    .send(title === undefined ? {} : { title });
  expect(res.status).toBe(201);
  return documentSchema.parse(res.body.document);
}

describe('schema', () => {
  it('keeps the database role enum in step with the shared roles', () => {
    expect([...documentRole.enumValues]).toEqual([...ROLES]);
  });

  it('allows only one owner per document', async () => {
    const doc = await createDoc(ada);
    await expect(
      ctx.pool.query(
        "INSERT INTO document_permissions (document_id, user_id, role) VALUES ($1, $2, 'owner')",
        [doc.id, grace.user.id],
      ),
    ).rejects.toThrow();
  });
});

describe('every route requires a session', () => {
  it('returns 401 without a cookie', async () => {
    const doc = await createDoc(ada);
    const id = doc.id;
    expect((await api().get('/api/documents')).status).toBe(401);
    expect((await api().post('/api/documents').send({})).status).toBe(401);
    expect((await api().get(`/api/documents/${id}`)).status).toBe(401);
    expect((await api().patch(`/api/documents/${id}`).send({ title: 'x' })).status).toBe(401);
    expect((await api().delete(`/api/documents/${id}`)).status).toBe(401);
  });
});

describe('POST /api/documents', () => {
  it('creates an untitled document owned by the caller', async () => {
    const doc = await createDoc(ada);
    expect(doc.title).toBe('Untitled document');
    expect(doc.role).toBe('owner');
    expect(doc.owner).toEqual({ id: ada.user.id, displayName: 'Ada Lovelace' });
    expect(doc.createdAt).toBe(current.toISOString());
  });

  it('stores the owner permission alongside the document', async () => {
    const doc = await createDoc(ada, '  Roadmap  ');
    expect(doc.title).toBe('Roadmap');
    const { rows } = await ctx.pool.query(
      'SELECT user_id, role FROM document_permissions WHERE document_id = $1',
      [doc.id],
    );
    expect(rows).toEqual([{ user_id: ada.user.id, role: 'owner' }]);
  });

  it('rejects a blank or over-long title', async () => {
    const blank = await api().post('/api/documents').set('Cookie', ada.cookie).send({ title: ' ' });
    expect(blank.status).toBe(400);
    const long = await api()
      .post('/api/documents')
      .set('Cookie', ada.cookie)
      .send({ title: 'x'.repeat(201) });
    expect(long.status).toBe(400);
    expect(apiErrorSchema.parse(long.body).code).toBe('VALIDATION_FAILED');
  });
});

describe('GET /api/documents', () => {
  it('lists only documents the user can access, newest edit first', async () => {
    const first = await createDoc(ada, 'First');
    tick();
    await createDoc(grace, "Grace's private notes");
    tick();
    const second = await createDoc(ada, 'Second');

    const res = await api().get('/api/documents').set('Cookie', ada.cookie);
    expect(res.status).toBe(200);
    const list = documentListResponseSchema.parse(res.body);
    expect(list.documents.map((d) => d.id)).toEqual([second.id, first.id]);
    expect(list.nextCursor).toBeNull();
  });

  it('includes documents shared with the user, with their role', async () => {
    const doc = await createDoc(grace, 'Shared with Ada');
    await grantRole(ctx.pool, doc.id, ada.user.id, 'viewer');

    const res = await api().get('/api/documents').set('Cookie', ada.cookie);
    const list = documentListResponseSchema.parse(res.body);
    expect(list.documents).toHaveLength(1);
    expect(list.documents[0]?.role).toBe('viewer');
    expect(list.documents[0]?.owner.displayName).toBe('Grace Hopper');
  });

  it('hides deleted documents', async () => {
    const doc = await createDoc(ada, 'Gone soon');
    await api().delete(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    const res = await api().get('/api/documents').set('Cookie', ada.cookie);
    expect(documentListResponseSchema.parse(res.body).documents).toHaveLength(0);
  });

  it('searches titles case-insensitively', async () => {
    await createDoc(ada, 'Quarterly Report');
    tick();
    await createDoc(ada, 'Meeting notes');

    const res = await api().get('/api/documents?query=REPORT').set('Cookie', ada.cookie);
    const titles = documentListResponseSchema.parse(res.body).documents.map((d) => d.title);
    expect(titles).toEqual(['Quarterly Report']);
  });

  it('treats % and _ in a search as plain text', async () => {
    await createDoc(ada, 'Growth 100% target');
    tick();
    await createDoc(ada, 'Ordinary');

    const percent = await api().get('/api/documents?query=%25').set('Cookie', ada.cookie);
    expect(documentListResponseSchema.parse(percent.body).documents).toHaveLength(1);
    const underscore = await api().get('/api/documents?query=_').set('Cookie', ada.cookie);
    expect(documentListResponseSchema.parse(underscore.body).documents).toHaveLength(0);
  });

  it('search never reaches documents the user cannot access', async () => {
    await createDoc(grace, 'Secret roadmap');
    const res = await api().get('/api/documents?query=secret').set('Cookie', ada.cookie);
    expect(documentListResponseSchema.parse(res.body).documents).toHaveLength(0);
  });

  it('pages through every document exactly once', async () => {
    const created: string[] = [];
    for (let i = 1; i <= 5; i++) {
      created.push((await createDoc(ada, `Doc ${i}`)).id);
      tick();
    }
    const expected = [...created].reverse();

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url: string = `/api/documents?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const res = await api().get(url).set('Cookie', ada.cookie);
      const page = documentListResponseSchema.parse(res.body);
      seen.push(...page.documents.map((d) => d.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);

    expect(seen).toEqual(expected);
    expect(pages).toBe(3);
  });

  it('rejects a bad cursor and out-of-range limits', async () => {
    const cursor = await api().get('/api/documents?cursor=garbage').set('Cookie', ada.cookie);
    expect(cursor.status).toBe(400);
    const limit = await api().get('/api/documents?limit=500').set('Cookie', ada.cookie);
    expect(limit.status).toBe(400);
  });
});

describe('GET /api/documents/:documentId', () => {
  it('returns the document to its owner', async () => {
    const doc = await createDoc(ada, 'Mine');
    const res = await api().get(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    expect(res.status).toBe(200);
    expect(res.body.document.id).toBe(doc.id);
  });

  it('returns it to a collaborator with their own role', async () => {
    const doc = await createDoc(grace, 'Shared');
    await grantRole(ctx.pool, doc.id, ada.user.id, 'editor');
    const res = await api().get(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    expect(res.status).toBe(200);
    expect(res.body.document.role).toBe('editor');
  });

  it('answers 404, not 403, for a document the user has no access to', async () => {
    const doc = await createDoc(grace, 'Private');
    const res = await api().get(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    expect(res.status).toBe(404);
    expect(apiErrorSchema.parse(res.body).code).toBe('NOT_FOUND');
  });

  it('answers 404 for deleted documents, unknown ids, and malformed ids', async () => {
    const doc = await createDoc(ada, 'Short-lived');
    await api().delete(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    const missing = '00000000-0000-4000-8000-000000000000';

    for (const id of [doc.id, missing, 'not-a-uuid']) {
      const res = await api().get(`/api/documents/${id}`).set('Cookie', ada.cookie);
      expect(res.status).toBe(404);
    }
  });
});

describe('PATCH /api/documents/:documentId', () => {
  it('lets the owner rename and advances updatedAt', async () => {
    const doc = await createDoc(ada, 'Draft');
    tick(10);
    const res = await api()
      .patch(`/api/documents/${doc.id}`)
      .set('Cookie', ada.cookie)
      .send({ title: '  Final  ' });
    expect(res.status).toBe(200);
    expect(res.body.document.title).toBe('Final');
    expect(res.body.document.updatedAt).toBe(current.toISOString());
  });

  it('lets an editor rename but not a viewer', async () => {
    const doc = await createDoc(grace, 'Team doc');
    await grantRole(ctx.pool, doc.id, ada.user.id, 'editor');

    const asEditor = await api()
      .patch(`/api/documents/${doc.id}`)
      .set('Cookie', ada.cookie)
      .send({ title: 'Renamed by editor' });
    expect(asEditor.status).toBe(200);

    const bob = await signUp(ctx.app, 'bob@example.com', 'Bob');
    await grantRole(ctx.pool, doc.id, bob.user.id, 'viewer');
    const asViewer = await api()
      .patch(`/api/documents/${doc.id}`)
      .set('Cookie', bob.cookie)
      .send({ title: 'Nope' });
    expect(asViewer.status).toBe(403);
    expect(apiErrorSchema.parse(asViewer.body).code).toBe('FORBIDDEN');
  });

  it('answers 404 to someone with no access, and rejects an empty title', async () => {
    const doc = await createDoc(grace, 'Private');
    const stranger = await api()
      .patch(`/api/documents/${doc.id}`)
      .set('Cookie', ada.cookie)
      .send({ title: 'Hijack' });
    expect(stranger.status).toBe(404);

    const mine = await createDoc(ada, 'Mine');
    const empty = await api()
      .patch(`/api/documents/${mine.id}`)
      .set('Cookie', ada.cookie)
      .send({ title: '' });
    expect(empty.status).toBe(400);
  });
});

describe('DELETE /api/documents/:documentId', () => {
  it('soft-deletes for the owner: gone from the API, kept in the database', async () => {
    const doc = await createDoc(ada, 'Delete me');
    const res = await api().delete(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    expect(res.status).toBe(204);

    const get = await api().get(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    expect(get.status).toBe(404);

    const { rows } = await ctx.pool.query('SELECT deleted_at FROM documents WHERE id = $1', [
      doc.id,
    ]);
    expect(rows[0].deleted_at).not.toBeNull();
  });

  it('forbids editors and viewers, and hides the document from strangers', async () => {
    const doc = await createDoc(grace, 'Grace owns this');
    await grantRole(ctx.pool, doc.id, ada.user.id, 'editor');
    const bob = await signUp(ctx.app, 'bob@example.com', 'Bob');
    await grantRole(ctx.pool, doc.id, bob.user.id, 'viewer');
    const eve = await signUp(ctx.app, 'eve@example.com', 'Eve');

    expect((await api().delete(`/api/documents/${doc.id}`).set('Cookie', ada.cookie)).status).toBe(
      403,
    );
    expect((await api().delete(`/api/documents/${doc.id}`).set('Cookie', bob.cookie)).status).toBe(
      403,
    );
    expect((await api().delete(`/api/documents/${doc.id}`).set('Cookie', eve.cookie)).status).toBe(
      404,
    );

    // None of those attempts changed anything.
    const still = await api().get(`/api/documents/${doc.id}`).set('Cookie', grace.cookie);
    expect(still.status).toBe(200);
  });

  it('answers 404 when the document is already deleted', async () => {
    const doc = await createDoc(ada, 'Twice');
    await api().delete(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    const again = await api().delete(`/api/documents/${doc.id}`).set('Cookie', ada.cookie);
    expect(again.status).toBe(404);
  });
});
