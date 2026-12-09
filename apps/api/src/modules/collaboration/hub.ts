import { randomUUID } from 'node:crypto';
import type { RawData, WebSocket } from 'ws';
import {
  COLLAB_DOC_EVICT_DELAY_MS,
  COMPACTION_INTERVAL_MS,
  COMPACTION_UPDATE_THRESHOLD,
  PERSIST_DEBOUNCE_MS,
  VERSION_INTERVAL_MS,
  VERSION_UPDATE_THRESHOLD,
  WS_CLOSE_FORBIDDEN,
} from '@collab/shared';
import type { Logger } from '@/lib/logger';
import type { ConnectionContext } from './authenticate-upgrade';
import { docChannel, encodeBusMessage, type Bus } from './bus';
import { TokenBucket } from './message-limiter';
import { DocumentSession, type Connection, type HubOptions, type SessionDeps } from './session';
import type { UpdatesRepository } from './updates.repository';

export const DEFAULT_HUB_OPTIONS: HubOptions = {
  persistDebounceMs: PERSIST_DEBOUNCE_MS,
  retryBaseMs: 1_000,
  retryMaxMs: 30_000,
  compactionThreshold: COMPACTION_UPDATE_THRESHOLD,
  compactionIntervalMs: COMPACTION_INTERVAL_MS,
  evictDelayMs: COLLAB_DOC_EVICT_DELAY_MS,
  heartbeatMs: 30_000,
  versionIntervalMs: VERSION_INTERVAL_MS,
  versionUpdateThreshold: VERSION_UPDATE_THRESHOLD,
  messageRatePerSecond: 200,
  messageBurst: 400,
  maxConnectionsPerDocument: 100,
  maxBufferedBytes: 16 * 1024 * 1024,
};

export interface HubDeps {
  bus: Bus;
  updates: UpdatesRepository;
  versions: SessionDeps['versions'];
  logger: Logger;
  options?: Partial<HubOptions>;
  now?: () => Date;
}

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  return new Uint8Array(data instanceof ArrayBuffer ? Buffer.from(data) : data);
}

/**
 * Owns the documents open on this server instance and connects sockets to them. A document is
 * loaded when its first participant arrives and dropped once it has been idle and fully saved.
 */
export class CollaborationHub {
  readonly instanceId = randomUUID();

  private readonly sessions = new Map<string, DocumentSession>();
  private readonly loading = new Map<string, Promise<DocumentSession>>();
  private readonly alive = new Map<WebSocket, boolean>();
  private readonly options: HubOptions;
  private heartbeat: NodeJS.Timeout | undefined;

  constructor(private readonly deps: HubDeps) {
    this.options = { ...DEFAULT_HUB_OPTIONS, ...deps.options };
  }

  get openDocuments(): number {
    return this.sessions.size;
  }

  /** Starts the keep-alive check that drops connections which stopped answering. */
  start(): void {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      for (const [ws, isAlive] of this.alive) {
        if (!isAlive) {
          ws.terminate();
          continue;
        }
        this.alive.set(ws, false);
        ws.ping();
      }
    }, this.options.heartbeatMs);
    this.heartbeat.unref();
  }

  /** Attaches an authenticated socket to its document. */
  connect(ws: WebSocket, context: ConnectionContext): void {
    const connection: Connection = { ws, context, clientIds: new Set() };
    const backlog: Uint8Array[] = [];
    const budget = new TokenBucket(this.options.messageRatePerSecond, this.options.messageBurst);
    let session: DocumentSession | undefined;
    let closed = false;

    this.alive.set(ws, true);
    ws.on('pong', () => this.alive.set(ws, true));
    ws.on('error', (error) => this.deps.logger.debug({ err: error }, 'collaboration socket error'));
    ws.on('close', () => {
      closed = true;
      this.alive.delete(ws);
      session?.removeConnection(connection);
    });

    // The document may still be loading. Messages are listened for right away and queued, because
    // a client starts talking as soon as the socket opens.
    ws.on('message', (data, isBinary) => {
      if (!isBinary) return;
      if (!budget.tryTake()) {
        // A well-behaved client sends far less than this; the limit protects everyone else.
        ws.close(1008, 'Too many messages');
        return;
      }
      const bytes = toBytes(data);
      if (session) session.handleMessage(connection, bytes);
      else backlog.push(bytes);
    });

    this.getSession(context.documentId).then(
      (ready) => {
        if (closed) {
          ready.scheduleEvict();
          return;
        }
        if (ready.connections.size >= this.options.maxConnectionsPerDocument) {
          ws.close(1013, 'This document has too many collaborators right now');
          ready.scheduleEvict();
          return;
        }
        session = ready;
        ready.addConnection(connection);
        for (const bytes of backlog) ready.handleMessage(connection, bytes);
        backlog.length = 0;
      },
      (error: unknown) => {
        this.deps.logger.error(
          { err: error, documentId: context.documentId },
          'could not open document',
        );
        ws.close(1011, 'Could not load the document');
      },
    );
  }

  /**
   * Disconnects a user (or everyone) from a document, on this instance and on every other one.
   * `code` says why: "no access" by default, or "permissions changed" to make the client reconnect.
   */
  async revoke(
    documentId: string,
    userId?: string,
    code: number = WS_CLOSE_FORBIDDEN,
  ): Promise<void> {
    this.sessions.get(documentId)?.closeConnections(userId, code);
    await this.deps.bus.publish(
      docChannel(documentId),
      encodeBusMessage({
        kind: 'revoke',
        from: this.instanceId,
        ...(userId ? { userId } : {}),
        code,
      }),
    );
  }

  /**
   * Restores a document to an earlier version, using this instance's copy of the document. Other
   * instances and every connected client receive the change like any other edit.
   */
  async restore(
    documentId: string,
    input: { snapshot: Uint8Array; actorId: string; sourceVersionId: string },
  ): Promise<{ restoredVersionId: string }> {
    const session = await this.getSession(documentId);
    try {
      return await session.restore(input);
    } finally {
      session.scheduleEvict(); // a no-op while anyone is connected
    }
  }

  async shutdown(): Promise<void> {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    const sessions = [...this.sessions.values()];
    this.sessions.clear();
    await Promise.allSettled(sessions.map((session) => session.shutdown()));
  }

  private getSession(documentId: string): Promise<DocumentSession> {
    const existing = this.sessions.get(documentId);
    if (existing && !existing.closing) return Promise.resolve(existing);

    const inFlight = this.loading.get(documentId);
    if (inFlight) return inFlight;

    const opening = DocumentSession.open(documentId, {
      instanceId: this.instanceId,
      bus: this.deps.bus,
      updates: this.deps.updates,
      versions: this.deps.versions,
      logger: this.deps.logger,
      options: this.options,
      now: this.deps.now ?? (() => new Date()),
      onIdle: (idle) => void this.evict(idle),
    }).then((session) => {
      this.sessions.set(documentId, session);
      return session;
    });
    const tracked = opening.finally(() => this.loading.delete(documentId));
    this.loading.set(documentId, tracked);
    return tracked;
  }

  private async evict(session: DocumentSession): Promise<void> {
    if (!(await session.prepareToClose())) {
      // Still has participants (nothing to do: leaving re-arms the timer) or has unsaved updates
      // because the database is failing (keep the document in memory and look again later).
      if (session.connections.size === 0) session.scheduleEvict();
      return;
    }
    if (this.sessions.get(session.documentId) === session) this.sessions.delete(session.documentId);
    await session.dispose();
  }
}
