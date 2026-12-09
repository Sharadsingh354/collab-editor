import { describe, expect, it } from 'vitest';
import { createMemoryTicketStore } from './ticket-store';

const claim = { userId: 'user-1', documentId: 'doc-1' };

describe('memory ticket store', () => {
  it('returns the claim once and then forgets the ticket', async () => {
    const store = createMemoryTicketStore();
    const { ticket } = await store.issue(claim);
    expect(await store.consume(ticket)).toEqual(claim);
    expect(await store.consume(ticket)).toBeUndefined();
  });

  it('issues distinct, unguessable tickets', async () => {
    const store = createMemoryTicketStore();
    const a = await store.issue(claim);
    const b = await store.issue(claim);
    expect(a.ticket === b.ticket).toBe(false);
    expect(a.ticket.length >= 43).toBe(true);
  });

  it('rejects unknown tickets', async () => {
    const store = createMemoryTicketStore();
    expect(await store.consume('made-up')).toBeUndefined();
  });

  it('expires tickets after their lifetime', async () => {
    let clock = 1_000_000;
    const store = createMemoryTicketStore(30, () => clock);
    const { ticket, expiresInSeconds } = await store.issue(claim);
    expect(expiresInSeconds).toBe(30);
    clock += 31_000;
    expect(await store.consume(ticket)).toBeUndefined();
  });

  it('accepts a ticket just inside its lifetime', async () => {
    let clock = 1_000_000;
    const store = createMemoryTicketStore(30, () => clock);
    const { ticket } = await store.issue(claim);
    clock += 29_000;
    expect(await store.consume(ticket)).toEqual(claim);
  });
});
