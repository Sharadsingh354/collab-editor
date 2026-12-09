import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  permissionsResponseSchema,
  shareLinkResponseSchema,
  type ShareableRole,
} from '@collab/shared';
import { joinDocument, until, type TestClient } from '../../../test/collab-client';
import { createTestContext, listen, signUp, type TestUser } from '../../../test/helpers';

const ctx = createTestContext();
let ada: TestUser; // owns the documents
let grace: TestUser;
let bob: TestUser;
let server: Awaited<ReturnType<typeof listen>>;
let clients: TestClient[] = [];

beforeEach(async () => {
  await ctx.reset();
  server = await listen(ctx);
  ada = await signUp(ctx.app, 'ada@example.com', 'Ada Lovelace');
  grace = await signUp(ctx.app, 'grace@example.com', 'Grace Hopper');
  bob = await signUp(ctx.app, 'bob@example.com', 'Bob Moore');
});
afterEach(async () => {
  for (const client of clients) client.dispose();
  clients = [];
  await server.close();
});
afterAll(() => ctx.close());

const api = () => request(ctx.app);

async function createDoc(as: TestUser = ada): Promise<string> {
  const res = await api().post('/api/documents').set('Cookie', as.cookie).send({ title: 'Plan' });
  return res.body.document.id as string;
}

const share = (as: TestUser, id: string, email: string, role: string) =>
  api().post(`/api/documents/${id}/share`).set('Cookie', as.cookie).send({ email, role });

const roleOf = async (as: TestUser, id: string) =>
  (await api().get(`/api/documents/${id}`).set('Cookie', as.cookie)).body.document?.role as
    string | undefined;

const tokenOf = (url: string) => url.split('/share/')[1] as string;

async function setLink(id: string, role: ShareableRole, as: TestUser = ada) {
  const res = await api().put(`/api/documents/${id}/link`).set('Cookie', as.cookie).send({ role });
  expect(res.status).toBe(200);
  return shareLinkResponseSchema.parse(res.body).link;
}

const accept = (as: TestUser, token: string) =>
  api().post(`/api/links/${token}/accept`).set('Cookie', as.cookie);

async function join(as: TestUser, id: string): Promise<TestClient> {
  const client = await joinDocument(ctx.app, server.port, as, id);
  clients.push(client);
  return client;
}

// ---- sharing with people --------------------------------------------------------------------

describe('POST /api/documents/:id/share', () => {
  it('gives another user access with the chosen role', async () => {
    const id = await createDoc();
    const res = await share(ada, id, 'Grace@Example.com', 'editor');
    expect(res.status).toBe(201);
    expect(res.body.permission.user.email).toBe('grace@example.com');
    expect(res.body.permission.role).toBe('editor');
    expect(await roleOf(grace, id)).toBe('editor');
  });

  it("lets the document appear in the collaborator's list", async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'viewer');
    const list = await api().get('/api/documents').set('Cookie', grace.cookie);
    expect(list.body.documents.map((d: { id: string }) => d.id)).toEqual([id]);
  });

  it('changes the role when the person already has access', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'viewer');
    const again = await share(ada, id, 'grace@example.com', 'editor');
    expect(again.status).toBe(201);
    expect(await roleOf(grace, id)).toBe('editor');
  });

  it('explains when the email has no account, and when it is the owner', async () => {
    const id = await createDoc();
    const unknown = await share(ada, id, 'nobody@example.com', 'viewer');
    expect(unknown.status).toBe(400);
    expect(apiErrorSchema.parse(unknown.body).details).toEqual({
      fields: { email: 'No account uses this email address.' },
    });

    const owner = await share(ada, id, 'ada@example.com', 'viewer');
    expect(owner.status).toBe(400);
    expect(await roleOf(ada, id)).toBe('owner'); // the owner's role is untouched
  });

  it('cannot hand out ownership', async () => {
    const id = await createDoc();
    expect((await share(ada, id, 'grace@example.com', 'owner')).status).toBe(400);
    expect(await roleOf(grace, id)).toBeUndefined();
  });

  it('is limited to the owner', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    await share(ada, id, 'bob@example.com', 'viewer');
    expect((await share(grace, id, 'bob@example.com', 'editor')).status).toBe(403);
    expect((await share(bob, id, 'grace@example.com', 'viewer')).status).toBe(403);

    const stranger = await signUp(ctx.app, 'eve@example.com', 'Eve');
    expect((await share(stranger, id, 'bob@example.com', 'editor')).status).toBe(404);
  });
});

describe('GET /api/documents/:id/permissions', () => {
  it('lists the owner first, then collaborators, and no link by default', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    await share(ada, id, 'bob@example.com', 'viewer');

    const res = await api().get(`/api/documents/${id}/permissions`).set('Cookie', ada.cookie);
    expect(res.status).toBe(200);
    const body = permissionsResponseSchema.parse(res.body);
    expect(body.permissions.map((p) => [p.user.displayName, p.role])).toEqual([
      ['Ada Lovelace', 'owner'],
      ['Grace Hopper', 'editor'],
      ['Bob Moore', 'viewer'],
    ]);
    expect(body.link).toBeNull();
    expect(JSON.stringify(res.body).includes('password')).toBe(false);
  });

  it('is only for the owner', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    expect(
      (await api().get(`/api/documents/${id}/permissions`).set('Cookie', grace.cookie)).status,
    ).toBe(403);
    expect(
      (await api().get(`/api/documents/${id}/permissions`).set('Cookie', bob.cookie)).status,
    ).toBe(404);
  });
});

describe('PATCH /api/documents/:id/permissions/:userId', () => {
  it("changes a collaborator's role", async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'viewer');
    const res = await api()
      .patch(`/api/documents/${id}/permissions/${grace.user.id}`)
      .set('Cookie', ada.cookie)
      .send({ role: 'editor' });
    expect(res.status).toBe(200);
    expect(res.body.permission.role).toBe('editor');
    expect(await roleOf(grace, id)).toBe('editor');
  });

  it('never changes the owner, and rejects unknown or malformed targets', async () => {
    const id = await createDoc();
    const patch = (target: string, role = 'viewer') =>
      api()
        .patch(`/api/documents/${id}/permissions/${target}`)
        .set('Cookie', ada.cookie)
        .send({ role });

    expect((await patch(ada.user.id)).status).toBe(400);
    expect(await roleOf(ada, id)).toBe('owner');
    expect((await patch(grace.user.id)).status).toBe(404); // has no access
    expect((await patch('not-a-uuid')).status).toBe(404);
    expect((await patch(grace.user.id, 'owner')).status).toBe(400);
  });

  it('is only for the owner', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    await share(ada, id, 'bob@example.com', 'viewer');
    const res = await api()
      .patch(`/api/documents/${id}/permissions/${bob.user.id}`)
      .set('Cookie', grace.cookie)
      .send({ role: 'editor' });
    expect(res.status).toBe(403);
    expect(await roleOf(bob, id)).toBe('viewer');
  });
});

describe('DELETE /api/documents/:id/permissions/:userId', () => {
  it('revokes access', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    const res = await api()
      .delete(`/api/documents/${id}/permissions/${grace.user.id}`)
      .set('Cookie', ada.cookie);
    expect(res.status).toBe(204);
    expect(await roleOf(grace, id)).toBeUndefined();

    const list = await api().get('/api/documents').set('Cookie', grace.cookie);
    expect(list.body.documents).toEqual([]);
  });

  it('cannot remove the owner, and answers 404 for someone without access', async () => {
    const id = await createDoc();
    const remove = (target: string, as: TestUser = ada) =>
      api().delete(`/api/documents/${id}/permissions/${target}`).set('Cookie', as.cookie);

    expect((await remove(ada.user.id)).status).toBe(400);
    expect((await remove(grace.user.id)).status).toBe(404);
    expect(await roleOf(ada, id)).toBe('owner');
  });

  it('is only for the owner', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    await share(ada, id, 'bob@example.com', 'viewer');
    const res = await api()
      .delete(`/api/documents/${id}/permissions/${bob.user.id}`)
      .set('Cookie', grace.cookie);
    expect(res.status).toBe(403);
    expect(await roleOf(bob, id)).toBe('viewer');
  });
});

// ---- share links ----------------------------------------------------------------------------

describe('share links', () => {
  it('creates a link, shows it to the owner, and returns the same one for the same role', async () => {
    const id = await createDoc();
    const first = await setLink(id, 'viewer');
    expect(first.url.startsWith('http://localhost:5173/share/')).toBe(true);
    expect((await setLink(id, 'viewer')).url).toBe(first.url);

    const list = await api().get(`/api/documents/${id}/permissions`).set('Cookie', ada.cookie);
    expect(permissionsResponseSchema.parse(list.body).link).toEqual(first);
  });

  it('keeps no token in the database', async () => {
    const id = await createDoc();
    const { url } = await setLink(id, 'editor');
    const { rows } = await ctx.pool.query('SELECT * FROM document_share_links');
    expect(JSON.stringify(rows).includes(tokenOf(url).split('.')[1] ?? 'x')).toBe(false);
  });

  it('replaces the link when the role changes, and the old link stops working', async () => {
    const id = await createDoc();
    const viewerLink = await setLink(id, 'viewer');
    const editorLink = await setLink(id, 'editor');
    expect(editorLink.url === viewerLink.url).toBe(false);

    expect((await accept(grace, tokenOf(viewerLink.url))).status).toBe(404);
    expect((await accept(grace, tokenOf(editorLink.url))).status).toBe(200);
  });

  it('can be turned off, which stops new joins but keeps people who already joined', async () => {
    const id = await createDoc();
    const { url } = await setLink(id, 'viewer');
    expect((await accept(grace, tokenOf(url))).status).toBe(200);

    const off = await api().delete(`/api/documents/${id}/link`).set('Cookie', ada.cookie);
    expect(off.status).toBe(204);
    expect((await accept(bob, tokenOf(url))).status).toBe(404);
    expect(await roleOf(grace, id)).toBe('viewer'); // already joined, still in

    const list = await api().get(`/api/documents/${id}/permissions`).set('Cookie', ada.cookie);
    expect(permissionsResponseSchema.parse(list.body).link).toBeNull();
  });

  it('can be created again after being turned off', async () => {
    const id = await createDoc();
    const first = await setLink(id, 'viewer');
    await api().delete(`/api/documents/${id}/link`).set('Cookie', ada.cookie);
    const second = await setLink(id, 'viewer');
    expect(second.url === first.url).toBe(false);
    expect((await accept(grace, tokenOf(second.url))).status).toBe(200);
  });

  it('is managed by the owner only', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    const put = (as: TestUser) =>
      api().put(`/api/documents/${id}/link`).set('Cookie', as.cookie).send({ role: 'viewer' });
    expect((await put(grace)).status).toBe(403);
    expect((await put(bob)).status).toBe(404);
    expect(
      (await api().delete(`/api/documents/${id}/link`).set('Cookie', grace.cookie)).status,
    ).toBe(403);
    expect((await put(ada)).status).toBe(200);
  });
});

describe('POST /api/links/:token/accept', () => {
  it("grants the link's role and returns the document as the visitor sees it", async () => {
    const id = await createDoc();
    const { url } = await setLink(id, 'viewer');
    const res = await accept(grace, tokenOf(url));
    expect(res.status).toBe(200);
    expect(res.body.document).toMatchObject({ id, role: 'viewer' });
    expect(res.body.document.owner.displayName).toBe('Ada Lovelace');
  });

  it('is safe to repeat', async () => {
    const id = await createDoc();
    const { url } = await setLink(id, 'editor');
    expect((await accept(grace, tokenOf(url))).status).toBe(200);
    expect((await accept(grace, tokenOf(url))).status).toBe(200);
    const { rows } = await ctx.pool.query(
      'SELECT count(*)::int AS n FROM document_permissions WHERE document_id = $1 AND user_id = $2',
      [id, grace.user.id],
    );
    expect(rows[0].n).toBe(1);
  });

  it('raises a viewer to editor but never lowers an editor or touches the owner', async () => {
    const id = await createDoc();
    const viewerLink = await setLink(id, 'viewer');

    // owner follows a viewer link: still the owner
    await accept(ada, tokenOf(viewerLink.url));
    expect(await roleOf(ada, id)).toBe('owner');

    // an editor follows a viewer link: still an editor
    await share(ada, id, 'grace@example.com', 'editor');
    await accept(grace, tokenOf(viewerLink.url));
    expect(await roleOf(grace, id)).toBe('editor');

    // a viewer follows an editor link: promoted
    await share(ada, id, 'bob@example.com', 'viewer');
    const editorLink = await setLink(id, 'editor');
    await accept(bob, tokenOf(editorLink.url));
    expect(await roleOf(bob, id)).toBe('editor');
  });

  it('answers 404 for forged, malformed, or revoked tokens, all alike', async () => {
    const id = await createDoc();
    const { url } = await setLink(id, 'viewer');
    const token = tokenOf(url);

    const bad = [`${token}x`, `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`, 'garbage', `${token.split('.')[0]}.`, ''];
    const messages = new Set<string>();
    for (const attempt of bad.filter(Boolean)) {
      const res = await accept(grace, attempt);
      expect(res.status).toBe(404);
      messages.add(apiErrorSchema.parse(res.body).message);
    }
    expect(messages.size).toBe(1);
    expect(await roleOf(grace, id)).toBeUndefined();
  });

  it('answers 404 once the document is deleted', async () => {
    const id = await createDoc();
    const { url } = await setLink(id, 'viewer');
    await api().delete(`/api/documents/${id}`).set('Cookie', ada.cookie);
    expect((await accept(grace, tokenOf(url))).status).toBe(404);
  });

  it('requires a session', async () => {
    const id = await createDoc();
    const { url } = await setLink(id, 'viewer');
    expect((await api().post(`/api/links/${tokenOf(url)}/accept`)).status).toBe(401);
  });
});

// ---- live sessions react immediately --------------------------------------------------------

describe('open editing sessions', () => {
  it('are closed when access is removed', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    const g = await join(grace, id);
    const a = await join(ada, id);
    expect(g.synced).toBe(true);

    await api()
      .delete(`/api/documents/${id}/permissions/${grace.user.id}`)
      .set('Cookie', ada.cookie);
    await until(() => g.closed !== undefined, { label: 'revoked session closing' });
    expect(g.closed?.code).toBe(4403);
    expect(a.closed).toBeUndefined();
  });

  it('are told to reconnect when a role changes, and the new role then applies', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'editor');
    const observer = await join(ada, id);
    const g = await join(grace, id);

    g.text.insert(0, 'as editor. ');
    await until(() => observer.text.toString() === 'as editor. ', {
      label: 'editor edit arriving',
    });

    await api()
      .patch(`/api/documents/${id}/permissions/${grace.user.id}`)
      .set('Cookie', ada.cookie)
      .send({ role: 'viewer' });
    await until(() => g.closed !== undefined, { label: 'downgraded session closing' });
    expect(g.closed?.code).toBe(4410);

    // Reconnecting as a viewer: reads work, writes are discarded.
    const again = await join(grace, id);
    expect(again.text.toString()).toBe('as editor. ');
    again.text.insert(0, 'FORGED ');
    await again.save();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(observer.text.toString()).toBe('as editor. ');
  });

  it('gain write access after a promotion', async () => {
    const id = await createDoc();
    await share(ada, id, 'grace@example.com', 'viewer');
    const observer = await join(ada, id);

    await api()
      .patch(`/api/documents/${id}/permissions/${grace.user.id}`)
      .set('Cookie', ada.cookie)
      .send({ role: 'editor' });

    const g = await join(grace, id);
    g.text.insert(0, 'now allowed');
    await until(() => observer.text.toString() === 'now allowed', {
      label: 'promoted edit arriving',
    });
  });

  it('are closed for everyone with access removed even if they only joined via a link', async () => {
    const id = await createDoc();
    const { url } = await setLink(id, 'editor');
    await accept(bob, tokenOf(url));
    const b = await join(bob, id);

    await api().delete(`/api/documents/${id}/permissions/${bob.user.id}`).set('Cookie', ada.cookie);
    await until(() => b.closed !== undefined, { label: 'link-joined session closing' });
    expect(b.closed?.code).toBe(4403);

    // The still-active link would let them straight back in, which is why the owner can turn it off.
    expect((await accept(bob, tokenOf(url))).status).toBe(200);
  });
});
