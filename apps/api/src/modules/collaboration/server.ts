import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { Database } from '@/db/client';
import type { Logger } from '@/lib/logger';
import { createPermissionService } from '@/modules/permissions/permissions.service';
import { createUsersRepository } from '@/modules/users/users.repository';
import { authenticateUpgrade, parseUpgradeUrl } from './authenticate-upgrade';
import type { Bus } from './bus';
import { CollaborationHub } from './hub';
import type { HubOptions } from './session';
import type { TicketStore } from './ticket-store';
import {
  createVersionsRepository,
  type VersionsRepository,
} from '@/modules/versions/versions.repository';
import { createUpdatesRepository, type UpdatesRepository } from './updates.repository';

// A client's first message after connecting can carry a whole document, so the limit is generous.
const MAX_MESSAGE_BYTES = 32 * 1024 * 1024;

export interface CollaborationServerDeps {
  db: Database;
  logger: Logger;
  bus: Bus;
  tickets: TicketStore;
  /** The only Origin allowed to open a socket, e.g. http://localhost:5173 */
  webOrigin: string;
  options?: Partial<HubOptions>;
  now?: () => Date;
  /** Replaceable in tests, to simulate a failing database. */
  updates?: UpdatesRepository;
  versions?: VersionsRepository;
}

export interface CollaborationServer {
  tickets: TicketStore;
  hub: CollaborationHub;
  /** Disconnects a user (or everyone) from a document across all server instances. */
  revoke(documentId: string, userId?: string, code?: number): Promise<void>;
  /** Restores a document to an earlier version on the live document. */
  restore(
    documentId: string,
    input: { snapshot: Uint8Array; actorId: string; sourceVersionId: string },
  ): Promise<{ restoredVersionId: string }>;
  /** Starts answering WebSocket upgrades on an HTTP server. */
  attach(server: Server): void;
  shutdown(): Promise<void>;
}

function rejectUpgrade(socket: Duplex, status: number, text: string): void {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

export function createCollaborationServer(deps: CollaborationServerDeps): CollaborationServer {
  const { db, logger, bus, tickets, webOrigin } = deps;
  const permissions = createPermissionService(db);
  const users = createUsersRepository(db);

  const hub = new CollaborationHub({
    bus,
    logger,
    updates: deps.updates ?? createUpdatesRepository(db),
    versions: deps.versions ?? createVersionsRepository(db),
    ...(deps.options ? { options: deps.options } : {}),
    ...(deps.now ? { now: deps.now } : {}),
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  async function handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    const target = parseUpgradeUrl(request.url ?? '/');
    if (!target) return rejectUpgrade(socket, 404, 'Not Found');

    // Browsers always send Origin on a WebSocket handshake, so this stops other sites from using a
    // visitor's browser to open sockets here.
    if (request.headers.origin !== webOrigin) return rejectUpgrade(socket, 403, 'Forbidden');

    const decision = await authenticateUpgrade(target, {
      tickets,
      authorize: async (userId, documentId) =>
        (await permissions.authorize(userId, documentId, 'read')).role,
      loadUser: (userId) => users.findById(userId),
    });

    // Failures are delivered as a WebSocket close code, which the browser can read; a rejected HTTP
    // upgrade would only appear to it as a generic network error.
    wss.handleUpgrade(request, socket, head, (ws) => {
      if (decision.ok) hub.connect(ws, decision.context);
      else ws.close(decision.code, decision.reason);
    });
  }

  return {
    tickets,
    hub,
    revoke: (documentId, userId, code) => hub.revoke(documentId, userId, code),
    restore: (documentId, input) => hub.restore(documentId, input),

    attach(server) {
      hub.start();
      server.on('upgrade', (request, socket, head) => {
        socket.on('error', () => socket.destroy());
        handleUpgrade(request, socket, head).catch((error: unknown) => {
          logger.error({ err: error }, 'collaboration upgrade failed');
          rejectUpgrade(socket, 500, 'Internal Server Error');
        });
      });
    },

    async shutdown() {
      await hub.shutdown();
      wss.close();
    },
  };
}
