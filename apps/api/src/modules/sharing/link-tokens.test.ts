import { describe, expect, it } from 'vitest';
import { createLinkToken, parseLinkToken } from './link-tokens';

const secret = 's'.repeat(32);
const linkId = '3f2b6c1e-8d0a-4c53-9a47-0d6f5b7c1a22';

describe('share link tokens', () => {
  it('round-trips the link id', () => {
    expect(parseLinkToken(createLinkToken(linkId, secret), secret)).toBe(linkId);
  });

  it('is stable, so the owner can be shown the same link again', () => {
    expect(createLinkToken(linkId, secret)).toBe(createLinkToken(linkId, secret));
  });

  it('is URL-safe', () => {
    expect(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]+$/.test(createLinkToken(linkId, secret))).toBe(true);
  });

  it('rejects a token signed with a different secret', () => {
    const token = createLinkToken(linkId, 'x'.repeat(32));
    expect(parseLinkToken(token, secret)).toBeUndefined();
  });

  it('rejects a tampered id or signature', () => {
    const token = createLinkToken(linkId, secret);
    const otherId = '9a8b7c6d-1111-4222-8333-444455556666';
    expect(parseLinkToken(`${otherId}.${token.split('.')[1]}`, secret)).toBeUndefined();
    expect(parseLinkToken(`${token}x`, secret)).toBeUndefined();
    expect(parseLinkToken(token.slice(0, -2), secret)).toBeUndefined();
  });

  it('rejects malformed input without throwing', () => {
    for (const bad of [
      '',
      '.',
      'abc',
      `${linkId}`,
      `${linkId}.`,
      'not-a-uuid.sig',
      `${linkId}.${'a'.repeat(500)}`,
    ]) {
      expect(parseLinkToken(bad, secret)).toBeUndefined();
    }
  });

  it('gives different links different tokens', () => {
    const other = '9a8b7c6d-1111-4222-8333-444455556666';
    expect(createLinkToken(linkId, secret) === createLinkToken(other, secret)).toBe(false);
  });
});
