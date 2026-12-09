import { describe, expect, it } from 'vitest';
import { awarenessUserSchema, COLLAB_MESSAGE, USER_COLORS, userColor } from './collab';

describe('userColor', () => {
  it('is stable for a given user', () => {
    const id = '3f2b6c1e-8d0a-4c53-9a47-0d6f5b7c1a22';
    expect(userColor(id)).toBe(userColor(id));
  });

  it('always returns one of the palette colors, as a 6-digit hex value', () => {
    for (let i = 0; i < 200; i++) {
      const color = userColor(`user-${i}`);
      expect((USER_COLORS as readonly string[]).includes(color)).toBe(true);
      expect(/^#[0-9a-f]{6}$/.test(color)).toBe(true);
    }
  });

  it('spreads different users across the palette', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) seen.add(userColor(`user-${i}`));
    expect(seen.size >= 8).toBe(true);
  });
});

describe('protocol constants', () => {
  it('keeps the standard y-websocket numbers and unique custom ones', () => {
    expect(COLLAB_MESSAGE.sync).toBe(0);
    expect(COLLAB_MESSAGE.awareness).toBe(1);
    const values = Object.values(COLLAB_MESSAGE);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe('awarenessUserSchema', () => {
  it('accepts a well-formed identity and rejects a malformed color', () => {
    const user = { id: 'u1', name: 'Ada', color: '#d9480f', avatarUrl: null };
    expect(awarenessUserSchema.safeParse(user).success).toBe(true);
    expect(
      awarenessUserSchema.safeParse({ ...user, color: 'red; background:url(x)' }).success,
    ).toBe(false);
  });
});
