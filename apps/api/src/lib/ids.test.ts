import { describe, expect, it } from 'vitest';
import { isUuid } from './ids';

describe('isUuid', () => {
  it('accepts UUIDs in either case', () => {
    expect(isUuid('3f2b6c1e-8d0a-4c53-9a47-0d6f5b7c1a22')).toBe(true);
    expect(isUuid('3F2B6C1E-8D0A-4C53-9A47-0D6F5B7C1A22')).toBe(true);
  });

  it('rejects everything else', () => {
    expect(isUuid('')).toBe(false);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid('3f2b6c1e-8d0a-4c53-9a47-0d6f5b7c1a2')).toBe(false);
    expect(isUuid("3f2b6c1e-8d0a-4c53-9a47-0d6f5b7c1a22'; DROP TABLE users;--")).toBe(false);
  });
});
