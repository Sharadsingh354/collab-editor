import { describe, expect, it } from 'vitest';
import { collectPresence, initialsOf } from './presence';

const user = (id: string, name: string) => ({ id, name, color: '#d9480f', avatarUrl: null });

describe('collectPresence', () => {
  it('lists other people, sorted by name', () => {
    const states = new Map<number, unknown>([
      [1, { user: user('u-grace', 'Grace'), cursor: null }],
      [2, { user: user('u-bob', 'Bob'), cursor: null }],
    ]);
    expect(collectPresence(states, 'u-ada').map((p) => p.name)).toEqual(['Bob', 'Grace']);
  });

  it('never includes the current user, even from another tab', () => {
    const states = new Map<number, unknown>([
      [1, { user: user('u-ada', 'Ada') }],
      [2, { user: user('u-ada', 'Ada') }],
      [3, { user: user('u-grace', 'Grace') }],
    ]);
    expect(collectPresence(states, 'u-ada').map((p) => p.id)).toEqual(['u-grace']);
  });

  it('shows a person once when they have several tabs open', () => {
    const states = new Map<number, unknown>([
      [1, { user: user('u-grace', 'Grace') }],
      [2, { user: user('u-grace', 'Grace') }],
    ]);
    expect(collectPresence(states, 'u-ada')).toHaveLength(1);
  });

  it('skips states that are empty, malformed or have a bad color', () => {
    const states = new Map<number, unknown>([
      [1, {}],
      [2, null],
      [3, 'text'],
      [4, { user: { id: 'x', name: 'X', color: 'url(evil)', avatarUrl: null } }],
      [5, { user: user('u-ok', 'Okay') }],
    ]);
    expect(collectPresence(states, 'u-ada').map((p) => p.id)).toEqual(['u-ok']);
  });
});

describe('initialsOf', () => {
  it('uses the first and last words', () => {
    expect(initialsOf('Ada Lovelace')).toBe('AL');
    expect(initialsOf('grace brewster murray hopper')).toBe('GH');
  });

  it('copes with one word, extra spaces and empty names', () => {
    expect(initialsOf('Plato')).toBe('P');
    expect(initialsOf('  Ada   Lovelace  ')).toBe('AL');
    expect(initialsOf('')).toBe('?');
  });
});
