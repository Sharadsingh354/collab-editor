import { describe, expect, it } from 'vitest';
import { identityFor, sanitizeAwarenessEntries, type AwarenessEntry } from './awareness-state';

const ada = identityFor({ id: 'user-ada', displayName: 'Ada', avatarUrl: null });
const cursor = {
  anchor: { type: { client: 1, clock: 2 }, assoc: 0 },
  head: { type: { client: 1, clock: 3 }, assoc: 0 },
};
const none = new Set<number>();

const entry = (clientId: number, state: unknown): AwarenessEntry => ({ clientId, clock: 1, state });

describe('sanitizeAwarenessEntries', () => {
  it('replaces a spoofed identity with the authenticated one', () => {
    const spoofed = entry(10, {
      user: { id: 'user-grace', name: 'Grace', color: '#000000' },
      cursor,
    });
    const [result] = sanitizeAwarenessEntries([spoofed], ada, none);
    expect(result?.state).toEqual({ user: ada, cursor });
  });

  it('drops every field except the cursor', () => {
    const [result] = sanitizeAwarenessEntries(
      [entry(10, { cursor, script: '<img onerror=x>', big: 'x'.repeat(5000) })],
      ada,
      none,
    );
    expect(Object.keys(result?.state as object).sort()).toEqual(['cursor', 'user']);
  });

  it('keeps a missing cursor as null and rejects malformed or oversized ones', () => {
    const states = [
      {},
      { cursor: 'nope' },
      { cursor: { anchor: {}, head: 1 } },
      { cursor: { anchor: { pad: 'x'.repeat(2000) }, head: {} } },
    ];
    for (const state of states) {
      const [result] = sanitizeAwarenessEntries([entry(10, state)], ada, none);
      expect((result?.state as { cursor: unknown }).cursor).toBe(null);
    }
  });

  it('ignores entries that are not objects', () => {
    expect(
      sanitizeAwarenessEntries([entry(10, 'text'), entry(11, 42), entry(12, [1])], ada, none),
    ).toEqual([]);
  });

  it('lets a client remove only its own presence', () => {
    const owned = new Set([10]);
    const result = sanitizeAwarenessEntries([entry(10, null), entry(99, null)], ada, owned);
    expect(result.map((e) => e.clientId)).toEqual([10]);
  });

  it('stops a connection from claiming more than a few client ids', () => {
    const owned = new Set([1, 2, 3, 4]);
    const result = sanitizeAwarenessEntries(
      [entry(5, { cursor }), entry(3, { cursor })],
      ada,
      owned,
    );
    expect(result.map((e) => e.clientId)).toEqual([3]);
  });

  it('claims new client ids while under the cap', () => {
    const result = sanitizeAwarenessEntries([entry(5, { cursor })], ada, new Set([1]));
    expect(result.map((e) => e.clientId)).toEqual([5]);
  });
});
