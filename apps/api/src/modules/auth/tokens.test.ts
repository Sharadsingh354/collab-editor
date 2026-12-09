import { describe, expect, it } from 'vitest';
import { ACCESS_TOKEN_TTL_SECONDS } from '@collab/shared';
import { createTokenService } from './tokens';

const secrets = { accessSecret: 'a'.repeat(32), refreshSecret: 'r'.repeat(32) };
const userId = '3f2b6c1e-8d0a-4c53-9a47-0d6f5b7c1a22';

describe('access tokens', () => {
  it('round-trips the user id', async () => {
    const tokens = createTokenService(secrets);
    const token = await tokens.signAccessToken(userId);
    expect(await tokens.verifyAccessToken(token)).toBe(userId);
  });

  it('rejects a token signed with a different secret', async () => {
    const token = await createTokenService(secrets).signAccessToken(userId);
    const other = createTokenService({ ...secrets, accessSecret: 'z'.repeat(32) });
    expect(await other.verifyAccessToken(token)).toBeUndefined();
  });

  it('rejects garbage and tampered tokens', async () => {
    const tokens = createTokenService(secrets);
    expect(await tokens.verifyAccessToken('not-a-jwt')).toBeUndefined();
    const token = await tokens.signAccessToken(userId);
    expect(await tokens.verifyAccessToken(`${token}x`)).toBeUndefined();
  });

  it('rejects an expired token and accepts one just inside its lifetime', async () => {
    const issuedAt = new Date('2026-01-01T00:00:00Z');
    const at = (seconds: number) => () => new Date(issuedAt.getTime() + seconds * 1000);

    const token = await createTokenService({ ...secrets, now: () => issuedAt }).signAccessToken(
      userId,
    );
    const justInside = createTokenService({ ...secrets, now: at(ACCESS_TOKEN_TTL_SECONDS - 1) });
    const justOutside = createTokenService({ ...secrets, now: at(ACCESS_TOKEN_TTL_SECONDS + 1) });

    expect(await justInside.verifyAccessToken(token)).toBe(userId);
    expect(await justOutside.verifyAccessToken(token)).toBeUndefined();
  });
});

describe('refresh tokens', () => {
  it('generates distinct, unguessable tokens', () => {
    const tokens = createTokenService(secrets);
    const a = tokens.generateRefreshToken();
    const b = tokens.generateRefreshToken();
    expect(a === b).toBe(false);
    expect(a.length >= 43).toBe(true);
  });

  it('hashes deterministically and depends on the secret', () => {
    const tokens = createTokenService(secrets);
    const other = createTokenService({ ...secrets, refreshSecret: 'q'.repeat(32) });
    expect(tokens.hashRefreshToken('abc')).toBe(tokens.hashRefreshToken('abc'));
    expect(tokens.hashRefreshToken('abc') === other.hashRefreshToken('abc')).toBe(false);
    expect(tokens.hashRefreshToken('abc') === 'abc').toBe(false);
  });
});
