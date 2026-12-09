import { createHmac, timingSafeEqual } from 'node:crypto';
import { isUuid } from '../../lib/ids';

// A share-link token is `<link id>.<signature>`. The signature is an HMAC of the id under a server
// secret, so the token needs no storage of its own: the owner can be shown the same link again at
// any time, nothing in the database can be turned into a working link, and a guessed id is useless
// without the signature.

const LABEL = 'share-link:';

function sign(linkId: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(LABEL + linkId)
    .digest('base64url');
}

export function createLinkToken(linkId: string, secret: string): string {
  return `${linkId}.${sign(linkId, secret)}`;
}

/** Returns the link id if the token is genuine, otherwise undefined. */
export function parseLinkToken(token: string, secret: string): string | undefined {
  const dot = token.indexOf('.');
  if (dot < 0) return undefined;

  const linkId = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!isUuid(linkId)) return undefined;

  const expected = Buffer.from(sign(linkId, secret));
  const given = Buffer.from(signature);
  // timingSafeEqual throws on different lengths, which here simply means "not the same".
  return given.length === expected.length && timingSafeEqual(given, expected) ? linkId : undefined;
}
