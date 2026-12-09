import { userColor, type AwarenessUser } from '@collab/shared';

/** One client's entry in an awareness update. `state` is null when the client has gone away. */
export interface AwarenessEntry {
  clientId: number;
  clock: number;
  state: unknown;
}

const MAX_CLIENTS_PER_CONNECTION = 4;
const MAX_CURSOR_JSON_LENGTH = 1_000;

export function identityFor(user: {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}): AwarenessUser {
  return {
    id: user.id,
    name: user.displayName,
    color: userColor(user.id),
    avatarUrl: user.avatarUrl,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keeps a cursor only if it has the {anchor, head} shape y-prosemirror writes, and is small. */
function sanitizeCursor(value: unknown): { anchor: unknown; head: unknown } | null {
  if (!isObject(value) || !isObject(value.anchor) || !isObject(value.head)) return null;
  const cursor = { anchor: value.anchor, head: value.head };
  return JSON.stringify(cursor).length <= MAX_CURSOR_JSON_LENGTH ? cursor : null;
}

/**
 * Presence is client-supplied, so it cannot be trusted as-is: left alone, one participant could
 * show up as someone else, attach arbitrary data, or erase another person's cursor. The server
 * therefore rewrites every entry:
 * - `user` is replaced with the identity the server authenticated for this connection;
 * - only a well-formed, small `cursor` survives, and every other field is dropped;
 * - a connection may only speak for the few client ids it has claimed, never someone else's.
 */
export function sanitizeAwarenessEntries(
  entries: readonly AwarenessEntry[],
  identity: AwarenessUser,
  ownedClientIds: ReadonlySet<number>,
): AwarenessEntry[] {
  const kept: AwarenessEntry[] = [];

  for (const entry of entries) {
    const owned = ownedClientIds.has(entry.clientId);

    if (entry.state === null) {
      if (owned) kept.push(entry); // a client may remove only its own presence
      continue;
    }
    if (!isObject(entry.state)) continue;
    if (!owned && ownedClientIds.size >= MAX_CLIENTS_PER_CONNECTION) continue;

    kept.push({
      clientId: entry.clientId,
      clock: entry.clock,
      state: { user: identity, cursor: sanitizeCursor(entry.state.cursor) },
    });
  }
  return kept;
}
