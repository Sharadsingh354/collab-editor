import { describe, expect, it } from 'vitest';
import { judgeRefreshToken } from './refresh-verdict';

const now = new Date('2026-01-01T12:00:00Z');
const future = new Date('2026-01-02T12:00:00Z');
const past = new Date('2025-12-31T12:00:00Z');

describe('judgeRefreshToken', () => {
  it('rejects tokens that are not in the database', () => {
    expect(judgeRefreshToken(undefined, now)).toBe('unknown');
  });

  it('accepts an active, unexpired token', () => {
    expect(judgeRefreshToken({ revokedAt: null, expiresAt: future }, now)).toBe('ok');
  });

  it('flags a revoked token as reused, even if it has not expired', () => {
    expect(judgeRefreshToken({ revokedAt: past, expiresAt: future }, now)).toBe('reused');
  });

  it('flags an unrevoked but expired token as expired', () => {
    expect(judgeRefreshToken({ revokedAt: null, expiresAt: past }, now)).toBe('expired');
    expect(judgeRefreshToken({ revokedAt: null, expiresAt: now }, now)).toBe('expired');
  });
});
