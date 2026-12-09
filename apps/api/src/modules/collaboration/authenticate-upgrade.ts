import {
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_UNAUTHENTICATED,
  COLLAB_WS_PATH,
  type AwarenessUser,
  type Role,
} from '@collab/shared';
import { isUuid } from '../../lib/ids';
import { AppError } from '../../middleware/error-handler';
import { identityFor } from './awareness-state';
import type { TicketStore } from './ticket-store';

export interface ConnectionContext {
  documentId: string;
  userId: string;
  role: Role;
  identity: AwarenessUser;
}

export type UpgradeDecision =
  { ok: true; context: ConnectionContext } | { ok: false; code: number; reason: string };

export interface UpgradeDeps {
  tickets: TicketStore;
  /** Resolves the user's role on the document, or throws an AppError (404/403) if they have none. */
  authorize: (userId: string, documentId: string) => Promise<Role>;
  loadUser: (
    userId: string,
  ) => Promise<{ id: string; displayName: string; avatarUrl: string | null } | undefined>;
}

const PATH_PATTERN = new RegExp(`^${COLLAB_WS_PATH}/([^/]+)$`);

/** Extracts the document id and ticket from a WebSocket upgrade URL, or undefined if it is not ours. */
export function parseUpgradeUrl(
  rawUrl: string,
): { documentId: string; ticket: string | null } | undefined {
  let url: URL;
  try {
    url = new URL(rawUrl, 'http://localhost');
  } catch {
    return undefined;
  }
  const match = PATH_PATTERN.exec(url.pathname);
  const documentId = match?.[1];
  return documentId ? { documentId, ticket: url.searchParams.get('ticket') } : undefined;
}

const deny = (code: number, reason: string): UpgradeDecision => ({ ok: false, code, reason });

/**
 * Decides whether a WebSocket may join a document. The ticket proves who is connecting; the
 * permission is checked again right now, so access revoked since the ticket was issued counts.
 * Failures become WebSocket close codes the browser can read (a rejected HTTP upgrade cannot).
 */
export async function authenticateUpgrade(
  request: { documentId: string; ticket: string | null },
  deps: UpgradeDeps,
): Promise<UpgradeDecision> {
  const { documentId, ticket } = request;
  if (!ticket) return deny(WS_CLOSE_UNAUTHENTICATED, 'Missing ticket');
  if (!isUuid(documentId)) return deny(WS_CLOSE_FORBIDDEN, 'No access to this document');

  const claim = await deps.tickets.consume(ticket);
  if (!claim || claim.documentId !== documentId) {
    return deny(WS_CLOSE_UNAUTHENTICATED, 'Invalid or expired ticket');
  }

  let role: Role;
  try {
    role = await deps.authorize(claim.userId, documentId);
  } catch (err) {
    if (err instanceof AppError && (err.status === 403 || err.status === 404)) {
      return deny(WS_CLOSE_FORBIDDEN, 'No access to this document');
    }
    throw err;
  }

  const user = await deps.loadUser(claim.userId);
  if (!user) return deny(WS_CLOSE_UNAUTHENTICATED, 'Unknown user');

  return { ok: true, context: { documentId, userId: user.id, role, identity: identityFor(user) } };
}
