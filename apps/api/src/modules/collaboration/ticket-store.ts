import { createHash, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { COLLAB_TICKET_TTL_SECONDS } from '@collab/shared';

export interface TicketClaim {
  userId: string;
  documentId: string;
}

/**
 * Tickets let a browser open a WebSocket without cookies (a WebSocket cannot carry custom headers).
 * A ticket is random, short-lived and single-use: the REST API issues one for a user and document,
 * and the collaboration server consumes it exactly once when the socket connects.
 */
export interface TicketStore {
  issue(claim: TicketClaim): Promise<{ ticket: string; expiresInSeconds: number }>;
  /** Returns the claim and invalidates the ticket, or undefined if unknown, used or expired. */
  consume(ticket: string): Promise<TicketClaim | undefined>;
}

const newTicket = () => randomBytes(32).toString('base64url');
// Only a hash is stored, so reading the store (a Redis dump, say) does not yield usable tickets.
const hashTicket = (ticket: string) => createHash('sha256').update(ticket).digest('hex');

export function createMemoryTicketStore(
  ttlSeconds = COLLAB_TICKET_TTL_SECONDS,
  now: () => number = Date.now,
): TicketStore {
  const claims = new Map<string, { claim: TicketClaim; expiresAt: number }>();

  return {
    async issue(claim) {
      const ticket = newTicket();
      claims.set(hashTicket(ticket), { claim, expiresAt: now() + ttlSeconds * 1000 });
      return { ticket, expiresInSeconds: ttlSeconds };
    },

    async consume(ticket) {
      const key = hashTicket(ticket);
      const entry = claims.get(key);
      claims.delete(key);
      return entry && entry.expiresAt > now() ? entry.claim : undefined;
    },
  };
}

export function createRedisTicketStore(
  redis: Redis,
  { ttlSeconds = COLLAB_TICKET_TTL_SECONDS, prefix = 'collab:ticket:' } = {},
): TicketStore {
  return {
    async issue(claim) {
      const ticket = newTicket();
      await redis.set(prefix + hashTicket(ticket), JSON.stringify(claim), 'EX', ttlSeconds);
      return { ticket, expiresInSeconds: ttlSeconds };
    },

    async consume(ticket) {
      // GETDEL is atomic, so two simultaneous connections cannot both use one ticket.
      const raw = await redis.getdel(prefix + hashTicket(ticket));
      if (!raw) return undefined;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === 'object' && parsed !== null) {
          const { userId, documentId } = parsed as Record<string, unknown>;
          if (typeof userId === 'string' && typeof documentId === 'string') {
            return { userId, documentId };
          }
        }
      } catch {
        // fall through
      }
      return undefined;
    },
  };
}
