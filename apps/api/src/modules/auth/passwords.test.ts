import { describe, expect, it } from 'vitest';
import { argon2Hasher } from './passwords';

describe('argon2Hasher', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await argon2Hasher.hash('correct horse battery');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await argon2Hasher.verify(hash, 'correct horse battery')).toBe(true);
    expect(await argon2Hasher.verify(hash, 'wrong password')).toBe(false);
  });

  it('salts every hash', async () => {
    const [a, b] = await Promise.all([argon2Hasher.hash('same'), argon2Hasher.hash('same')]);
    expect(a === b).toBe(false);
  });

  it('treats a malformed stored hash as a failed match', async () => {
    expect(await argon2Hasher.verify('not-a-hash', 'anything')).toBe(false);
  });
});
