import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { can, CAPABILITIES } from '@collab/shared';
import { joinDocument, until, type TestClient } from '../../../test/collab-client';
import { createTestContext, grantRole, listen, signUp, type TestUser } from '../../../test/helpers';

/**
 * The role matrix from the PRD, checked end to end: every capability, for every kind of caller,
 * over REST and over the WebSocket. Expected statuses are written out by hand so that a change to
 * the rules has to be a deliberate edit here.
 */

type Actor = 'owner' | 'editor' | 'viewer' | 'stranger';

const EXPECTED: Record<
  Actor,
  {
    read: number;
    rename: number;
    listPeople: number;
    shareWithPerson: number;
    manageLink: number;
    ticket: number;
    remove: number;
    writesReachDocument: boolean;
  }
> = {
  owner: {
    read: 200,
    rename: 200,
    listPeople: 200,
    shareWithPerson: 201,
    manageLink: 200,
    ticket: 200,
    remove: 204,
    writesReachDocument: true,
  },
  editor: {
    read: 200,
    rename: 200,
    listPeople: 403,
    shareWithPerson: 403,
    manageLink: 403,
    ticket: 200,
    remove: 403,
    writesReachDocument: true,
  },
  viewer: {
    read: 200,
    rename: 403,
    listPeople: 403,
    shareWithPerson: 403,
    manageLink: 403,
    ticket: 200,
    remove: 403,
    writesReachDocument: false,
  },
  stranger: {
    read: 404,
    rename: 404,
    listPeople: 404,
    shareWithPerson: 404,
    manageLink: 404,
    ticket: 404,
    remove: 404,
    writesReachDocument: false,
  },
};

const ctx = createTestContext();
let server: Awaited<ReturnType<typeof listen>>;
let people: Record<Actor, TestUser>;
let target: TestUser; // someone the owner may share with
let clients: TestClient[] = [];

beforeEach(async () => {
  await ctx.reset();
  server = await listen(ctx);
  people = {
    owner: await signUp(ctx.app, 'owner@example.com', 'Olivia Owner'),
    editor: await signUp(ctx.app, 'editor@example.com', 'Eddie Editor'),
    viewer: await signUp(ctx.app, 'viewer@example.com', 'Vera Viewer'),
    stranger: await signUp(ctx.app, 'stranger@example.com', 'Sam Stranger'),
  };
  target = await signUp(ctx.app, 'target@example.com', 'Tina Target');
});
afterEach(async () => {
  for (const client of clients) client.dispose();
  clients = [];
  await server.close();
});
afterAll(() => ctx.close());

const api = () => request(ctx.app);

async function documentFor(): Promise<string> {
  const res = await api()
    .post('/api/documents')
    .set('Cookie', people.owner.cookie)
    .send({ title: 'Matrix' });
  const id = res.body.document.id as string;
  await grantRole(ctx.pool, id, people.editor.user.id, 'editor');
  await grantRole(ctx.pool, id, people.viewer.user.id, 'viewer');
  return id;
}

describe.each(Object.keys(EXPECTED) as Actor[])('as %s, over REST', (actor) => {
  const expected = EXPECTED[actor];
  const as = () => people[actor].cookie;

  it('reads', async () => {
    const id = await documentFor();
    expect((await api().get(`/api/documents/${id}`).set('Cookie', as())).status).toBe(
      expected.read,
    );
  });

  it('renames', async () => {
    const id = await documentFor();
    const res = await api()
      .patch(`/api/documents/${id}`)
      .set('Cookie', as())
      .send({ title: 'New' });
    expect(res.status).toBe(expected.rename);
  });

  it('lists who has access', async () => {
    const id = await documentFor();
    expect((await api().get(`/api/documents/${id}/permissions`).set('Cookie', as())).status).toBe(
      expected.listPeople,
    );
  });

  it('shares with another person', async () => {
    const id = await documentFor();
    const res = await api()
      .post(`/api/documents/${id}/share`)
      .set('Cookie', as())
      .send({ email: target.user.email, role: 'viewer' });
    expect(res.status).toBe(expected.shareWithPerson);
  });

  it('manages the invite link', async () => {
    const id = await documentFor();
    const res = await api()
      .put(`/api/documents/${id}/link`)
      .set('Cookie', as())
      .send({ role: 'viewer' });
    expect(res.status).toBe(expected.manageLink);
  });

  it('asks for a collaboration ticket', async () => {
    const id = await documentFor();
    expect((await api().post(`/api/documents/${id}/ticket`).set('Cookie', as())).status).toBe(
      expected.ticket,
    );
  });

  it('deletes', async () => {
    const id = await documentFor();
    expect((await api().delete(`/api/documents/${id}`).set('Cookie', as())).status).toBe(
      expected.remove,
    );
  });
});

describe.each(['owner', 'editor', 'viewer'] as const)('as %s, over the WebSocket', (actor) => {
  it(`has ${EXPECTED[actor].writesReachDocument ? 'its' : 'none of its'} edits reach the document`, async () => {
    const id = await documentFor();
    const observer = await joinDocument(ctx.app, server.port, people.owner, id);
    clients.push(observer);

    const writer = await joinDocument(ctx.app, server.port, people[actor], id);
    clients.push(writer);
    expect(writer.synced).toBe(true);

    writer.text.insert(0, 'edit');
    if (EXPECTED[actor].writesReachDocument) {
      await until(() => observer.text.toString() === 'edit', {
        label: 'edit reaching the observer',
      });
    } else {
      await writer.save(); // the server answers, but the edit must not have been applied
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(observer.text.toString()).toBe('');
    }
  });
});

describe('a stranger over the WebSocket', () => {
  it('cannot even obtain a ticket, so cannot connect', async () => {
    const id = await documentFor();
    await expect(joinDocument(ctx.app, server.port, people.stranger, id)).rejects.toThrow(
      'ticket request failed: 404',
    );
  });
});

describe('the matrix in @collab/shared', () => {
  it('agrees with the statuses above for each capability', () => {
    // The HTTP expectations are the authority; this guards the shared rules that produce them.
    for (const [actor, role] of [
      ['owner', 'owner'],
      ['editor', 'editor'],
      ['viewer', 'viewer'],
    ] as const) {
      const expected = EXPECTED[actor];
      expect(can(role, 'read')).toBe(expected.read === 200);
      expect(can(role, 'edit')).toBe(expected.rename === 200);
      expect(can(role, 'managePermissions')).toBe(expected.listPeople === 200);
      expect(can(role, 'share')).toBe(expected.shareWithPerson === 201);
      expect(can(role, 'delete')).toBe(expected.remove === 204);
    }
    expect(CAPABILITIES.length).toBe(7);
  });
});
