import { z } from 'zod';

/** WebSocket endpoint: /collaboration/:documentId?ticket=... */
export const COLLAB_WS_PATH = '/collaboration';

/**
 * First varUint of every binary WebSocket message. 0 and 1 are the standard y-websocket types, so
 * the sync and awareness protocols from y-protocols work unchanged. 4 to 6 are ours: the save
 * acknowledgement that drives the "Saving... / Saved" indicator.
 */
export const COLLAB_MESSAGE = {
  sync: 0,
  awareness: 1,
  /** client -> server: varUint seq. "Tell me once everything I sent before this is persisted." */
  saveRequest: 4,
  /** server -> client: varUint seq. Everything sent before saveRequest(seq) is now durable. */
  saveAck: 5,
  /** server -> client: persistence is failing; the server keeps retrying. */
  saveFailed: 6,
} as const;

export const ticketResponseSchema = z.object({
  ticket: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
});
export type TicketResponse = z.infer<typeof ticketResponseSchema>;

/** Who someone is in the presence list and on their cursor. Set by the server, never the client. */
export const awarenessUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  avatarUrl: z.string().nullable(),
});
export type AwarenessUser = z.infer<typeof awarenessUserSchema>;

// Dark enough that white text on top of them is readable (used for cursor name labels).
export const USER_COLORS = [
  '#d9480f',
  '#c2255c',
  '#7048e8',
  '#1c7ed6',
  '#0b7285',
  '#2b8a3e',
  '#b45309',
  '#a61e4d',
  '#5f3dc4',
  '#087f5b',
] as const;

/** A stable color per user, so a person looks the same in every session and on every device. */
export function userColor(userId: string): string {
  let hash = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < userId.length; i++) {
    hash ^= userId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return USER_COLORS[hash % USER_COLORS.length] as string;
}
