import { describe, expect, it } from 'vitest';
import { AppError } from '../../middleware/error-handler';
import { authenticateUpgrade, parseUpgradeUrl, type UpgradeDeps } from './authenticate-upgrade';
import { createMemoryTicketStore } from './ticket-store';

const DOC = '3f2b6c1e-8d0a-4c53-9a47-0d6f5b7c1a22';
const OTHER_DOC = '9a8b7c6d-1111-4222-8333-444455556666';
const ada = { id: 'user-ada', displayName: 'Ada', avatarUrl: null };

function setup(overrides: Partial<UpgradeDeps> = {}) {
  const tickets = createMemoryTicketStore();
  const deps: UpgradeDeps = {
    tickets,
    authorize: async () => 'editor',
    loadUser: async () => ada,
    ...overrides,
  };
  const issue = async (documentId = DOC) =>
    (await tickets.issue({ userId: ada.id, documentId })).ticket;
  return { deps, issue };
}

describe('parseUpgradeUrl', () => {
  it('extracts the document id and ticket', () => {
    expect(parseUpgradeUrl(`/collaboration/${DOC}?ticket=abc`)).toEqual({
      documentId: DOC,
      ticket: 'abc',
    });
    expect(parseUpgradeUrl(`/collaboration/${DOC}`)).toEqual({ documentId: DOC, ticket: null });
  });

  it('ignores other paths', () => {
    expect(parseUpgradeUrl('/')).toBeUndefined();
    expect(parseUpgradeUrl('/api/health')).toBeUndefined();
    expect(parseUpgradeUrl('/collaboration')).toBeUndefined();
    expect(parseUpgradeUrl(`/collaboration/${DOC}/extra`)).toBeUndefined();
  });
});

describe('authenticateUpgrade', () => {
  it('admits a valid ticket and reports the role and a server-built identity', async () => {
    const { deps, issue } = setup();
    const decision = await authenticateUpgrade({ documentId: DOC, ticket: await issue() }, deps);
    expect(decision.ok).toBe(true);
    if (decision.ok) {
      expect(decision.context.role).toBe('editor');
      expect(decision.context.identity.name).toBe('Ada');
      expect(decision.context.identity.id).toBe('user-ada');
    }
  });

  it('rejects a missing ticket with the unauthenticated code', async () => {
    const { deps } = setup();
    const decision = await authenticateUpgrade({ documentId: DOC, ticket: null }, deps);
    expect(decision).toEqual({ ok: false, code: 4401, reason: 'Missing ticket' });
  });

  it('rejects a ticket that is unknown or already used', async () => {
    const { deps, issue } = setup();
    const ticket = await issue();
    expect((await authenticateUpgrade({ documentId: DOC, ticket }, deps)).ok).toBe(true);
    const again = await authenticateUpgrade({ documentId: DOC, ticket }, deps);
    expect(again.ok === false && again.code).toBe(4401);
    const made = await authenticateUpgrade({ documentId: DOC, ticket: 'made-up' }, deps);
    expect(made.ok === false && made.code).toBe(4401);
  });

  it('rejects a ticket issued for a different document', async () => {
    const { deps, issue } = setup();
    const decision = await authenticateUpgrade(
      { documentId: OTHER_DOC, ticket: await issue(DOC) },
      deps,
    );
    expect(decision.ok === false && decision.code).toBe(4401);
  });

  it('rejects a malformed document id without touching the ticket', async () => {
    const { deps, issue } = setup();
    const ticket = await issue();
    const decision = await authenticateUpgrade({ documentId: 'not-a-uuid', ticket }, deps);
    expect(decision.ok === false && decision.code).toBe(4403);
    // The ticket was not burned by the malformed request.
    expect((await authenticateUpgrade({ documentId: DOC, ticket }, deps)).ok).toBe(true);
  });

  it('rechecks permission at connect time, so revoked access is refused', async () => {
    const { deps, issue } = setup({
      authorize: async () => {
        throw new AppError(404, 'NOT_FOUND', 'Document not found.');
      },
    });
    const decision = await authenticateUpgrade({ documentId: DOC, ticket: await issue() }, deps);
    expect(decision.ok === false && decision.code).toBe(4403);
  });

  it('lets unexpected errors propagate rather than reporting them as access problems', async () => {
    const { deps, issue } = setup({
      authorize: async () => {
        throw new Error('database exploded');
      },
    });
    await expect(
      authenticateUpgrade({ documentId: DOC, ticket: await issue() }, deps),
    ).rejects.toThrow('database exploded');
  });

  it('rejects a ticket whose user no longer exists', async () => {
    const { deps, issue } = setup({ loadUser: async () => undefined });
    const decision = await authenticateUpgrade({ documentId: DOC, ticket: await issue() }, deps);
    expect(decision.ok === false && decision.code).toBe(4401);
  });
});
