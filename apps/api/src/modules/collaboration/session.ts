import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { WebSocket } from 'ws';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import {
  can,
  COLLAB_MESSAGE,
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_PERMISSIONS_CHANGED,
} from '@collab/shared';
import type { Logger } from '@/lib/logger';
import { thresholdReached, versionDelayMs } from '@/modules/versions/version-rules';
import type { VersionsRepository } from '@/modules/versions/versions.repository';
import { decodeAwarenessUpdate, encodeAwarenessEntries } from './awareness-codec';
import { sanitizeAwarenessEntries } from './awareness-state';
import type { ConnectionContext } from './authenticate-upgrade';
import { decodeBusMessage, docChannel, encodeBusMessage, type Bus, type BusMessage } from './bus';
import {
  allAwarenessMessage,
  awarenessMessage,
  saveAckMessage,
  saveFailedMessage,
  syncStep1Message,
  updateMessage,
} from './protocol';
import { replaceContent } from './restore-content';
import { UpdateQueue } from './update-queue';
import type { UpdatesRepository } from './updates.repository';

export interface HubOptions {
  persistDebounceMs: number;
  retryBaseMs: number;
  retryMaxMs: number;
  /** Compact the update log after this many writes... */
  compactionThreshold: number;
  /** ...or this often, whichever comes first (only if there is something to compact). */
  compactionIntervalMs: number;
  /** How long a document stays in memory after its last participant leaves. */
  evictDelayMs: number;
  heartbeatMs: number;
  /** Take an automatic version when the document changed and this long has passed since the last. */
  versionIntervalMs: number;
  /** ...or when this many changes have piled up. */
  versionUpdateThreshold: number;
  /** Sustained messages per second one connection may send... */
  messageRatePerSecond: number;
  /** ...with this much burst. Beyond it the connection is closed. */
  messageBurst: number;
  maxConnectionsPerDocument: number;
  /** A connection with more than this queued to send is not keeping up and is dropped. */
  maxBufferedBytes: number;
}

export interface Connection {
  ws: WebSocket;
  context: ConnectionContext;
  /** Awareness client ids this connection has spoken for. */
  clientIds: Set<number>;
}

export interface SessionDeps {
  instanceId: string;
  bus: Bus;
  updates: UpdatesRepository;
  versions: Pick<VersionsRepository, 'createAuto' | 'createRestorePair' | 'latestCreatedAt'>;
  logger: Logger;
  options: HubOptions;
  now: () => Date;
  /** Called when the session has had no participants for evictDelayMs. */
  onIdle: (session: DocumentSession) => void;
}

// Transaction origins for updates that did not come from a connection. Updates from the database
// or from another instance are already stored by whoever produced them, so they are not saved again.
const LOAD = Symbol('load');
const BUS = Symbol('bus');
const RESTORE = Symbol('restore');

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const fromBase64 = (text: string) => new Uint8Array(Buffer.from(text, 'base64'));

/**
 * One document held in memory on this server: its Yjs doc, who is connected, and the machinery
 * that persists changes and shares them with other server instances.
 */
export class DocumentSession {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly connections = new Set<Connection>();
  /** True once eviction has begun; the hub then ignores this session and loads a fresh one. */
  closing = false;

  private readonly queue: UpdateQueue;
  private unsubscribe: (() => Promise<void>) | undefined;
  /** Bus messages that arrive while the document is still loading, replayed afterwards. */
  private inbox: string[] | undefined = [];
  private rowsSinceCompaction = 0;
  private compacting = false;
  private failing = false;

  // Version history bookkeeping.
  private updatesSinceVersion = 0;
  private lastVersionAt = new Date(0);
  private lastEditorId: string | undefined;
  private versionTimer: NodeJS.Timeout | undefined;
  private versioning = false;
  private restoring = false;
  private restoreChain: Promise<unknown> = Promise.resolve();
  private evictTimer: NodeJS.Timeout | undefined;
  private compactionTimer: NodeJS.Timeout | undefined;

  private constructor(
    readonly documentId: string,
    private readonly deps: SessionDeps,
  ) {
    // The server is not a participant, so it has no presence of its own.
    this.awareness.setLocalState(null);

    this.queue = new UpdateQueue(
      {
        debounceMs: deps.options.persistDebounceMs,
        retryBaseMs: deps.options.retryBaseMs,
        retryMaxMs: deps.options.retryMaxMs,
      },
      {
        append: (update) => deps.updates.append(documentId, update, deps.now()),
        merge: (updates) => Y.mergeUpdates(updates),
        onFailure: (error, attempt) => this.onPersistFailure(error, attempt),
        onFlushed: () => this.onPersisted(),
      },
    );

    this.doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
  }

  static async open(documentId: string, deps: SessionDeps): Promise<DocumentSession> {
    const session = new DocumentSession(documentId, deps);
    try {
      await session.load();
    } catch (error) {
      await session.dispose();
      throw error;
    }
    return session;
  }

  private async load(): Promise<void> {
    // Subscribe before reading the database so nothing another instance publishes is missed.
    this.unsubscribe = await this.deps.bus.subscribe(docChannel(this.documentId), (raw) => {
      if (this.inbox) this.inbox.push(raw);
      else this.handleBusMessage(raw);
    });

    const { updates, rowCount } = await this.deps.updates.loadAll(this.documentId);
    for (const update of updates) Y.applyUpdate(this.doc, update, LOAD);
    this.rowsSinceCompaction = rowCount;

    // With no versions yet, the first automatic one is due a full interval after the document opens.
    const latestVersion = await this.deps.versions.latestCreatedAt(this.documentId);
    this.lastVersionAt = latestVersion ?? this.deps.now();

    const buffered = this.inbox ?? [];
    this.inbox = undefined;
    for (const raw of buffered) this.handleBusMessage(raw);

    // Ask other instances for anything they hold that has not reached the database yet.
    this.publish({
      kind: 'sync1',
      from: this.deps.instanceId,
      stateVector: toBase64(Y.encodeStateVector(this.doc)),
    });

    this.compactionTimer = setInterval(
      () => void this.maybeCompact(2),
      this.deps.options.compactionIntervalMs,
    );
    this.compactionTimer.unref();
    if (this.rowsSinceCompaction >= this.deps.options.compactionThreshold) {
      void this.maybeCompact(2);
    }
  }

  // ---- connections ------------------------------------------------------------------------

  addConnection(connection: Connection): void {
    this.cancelEvict();
    this.connections.add(connection);

    this.send(connection, syncStep1Message(this.doc));
    const presence = allAwarenessMessage(this.awareness);
    if (presence) this.send(connection, presence);
    if (this.failing) this.send(connection, saveFailedMessage());
  }

  removeConnection(connection: Connection): void {
    this.connections.delete(connection);
    // Their cursor and presence vanish for everyone else.
    if (connection.clientIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(
        this.awareness,
        [...connection.clientIds],
        'disconnect',
      );
    }
    this.scheduleEvictIfIdle();
  }

  /**
   * Closes the connections of one user (or everyone). The default code means "no access"; the
   * permissions-changed code tells the browser to reconnect and pick up its new role.
   */
  closeConnections(userId?: string, code: number = WS_CLOSE_FORBIDDEN): void {
    const reason = code === WS_CLOSE_PERMISSIONS_CHANGED ? 'Permissions changed' : 'Access revoked';
    for (const connection of this.connections) {
      if (userId === undefined || connection.context.userId === userId) {
        connection.ws.close(code, reason);
      }
    }
  }

  // ---- incoming messages ------------------------------------------------------------------

  handleMessage(connection: Connection, data: Uint8Array): void {
    try {
      const decoder = decoding.createDecoder(data);
      const type = decoding.readVarUint(decoder);

      switch (type) {
        case COLLAB_MESSAGE.sync:
          this.handleSync(connection, decoder);
          break;
        case COLLAB_MESSAGE.awareness:
          this.handleAwareness(connection, decoding.readVarUint8Array(decoder));
          break;
        case COLLAB_MESSAGE.saveRequest: {
          const seq = decoding.readVarUint(decoder);
          this.queue.whenPersisted(() => this.send(connection, saveAckMessage(seq)));
          break;
        }
        default:
          break; // unknown message types are ignored
      }
    } catch (error) {
      this.deps.logger.warn(
        { err: error, documentId: this.documentId },
        'malformed collaboration message',
      );
      connection.ws.close(1003, 'Malformed message');
    }
  }

  private handleSync(connection: Connection, decoder: decoding.Decoder): void {
    const syncType = decoding.readVarUint(decoder);

    if (syncType === syncProtocol.messageYjsSyncStep1) {
      // Reading is allowed for every role: answer with what the client is missing.
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
      syncProtocol.readSyncStep1(decoder, encoder, this.doc);
      this.send(connection, encoding.toUint8Array(encoder));
      return;
    }

    if (
      syncType === syncProtocol.messageYjsSyncStep2 ||
      syncType === syncProtocol.messageYjsUpdate
    ) {
      // This is the write path, so the role is enforced here, on the server. A viewer's client may
      // send whatever it likes; none of it reaches the document.
      if (!can(connection.context.role, 'edit')) {
        this.deps.logger.debug(
          { documentId: this.documentId, userId: connection.context.userId },
          'dropped an update from a read-only connection',
        );
        return;
      }
      Y.applyUpdate(this.doc, decoding.readVarUint8Array(decoder), connection);
    }
  }

  private handleAwareness(connection: Connection, update: Uint8Array): void {
    const entries = sanitizeAwarenessEntries(
      decodeAwarenessUpdate(update),
      connection.context.identity,
      connection.clientIds,
    );
    if (entries.length === 0) return;
    awarenessProtocol.applyAwarenessUpdate(
      this.awareness,
      encodeAwarenessEntries(entries),
      connection,
    );
  }

  // ---- document and awareness events ------------------------------------------------------

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    const source = this.asConnection(origin);
    const message = updateMessage(update);
    for (const connection of this.connections) {
      if (connection !== source) this.send(connection, message);
    }

    if (origin === LOAD || origin === BUS) return;
    this.queue.enqueue(update);
    this.publish({ kind: 'update', from: this.deps.instanceId, update: toBase64(update) });

    this.updatesSinceVersion += 1;
    if (source) this.lastEditorId = source.context.userId;
    this.checkVersionDue();
  };

  private readonly onAwarenessUpdate = (
    changes: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    const source = this.asConnection(origin);
    if (source) {
      for (const id of changes.added) source.clientIds.add(id);
      for (const id of changes.removed) source.clientIds.delete(id);
    }

    const changed = [...changes.added, ...changes.updated, ...changes.removed];
    const update = awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed);
    const message = awarenessMessage(update);
    for (const connection of this.connections) {
      if (connection !== source) this.send(connection, message);
    }
    if (origin !== BUS) {
      this.publish({ kind: 'awareness', from: this.deps.instanceId, update: toBase64(update) });
    }
  };

  private asConnection(origin: unknown): Connection | undefined {
    return typeof origin === 'object' &&
      origin !== null &&
      this.connections.has(origin as Connection)
      ? (origin as Connection)
      : undefined;
  }

  // ---- other server instances -------------------------------------------------------------

  private publish(message: BusMessage): void {
    this.deps.bus
      .publish(docChannel(this.documentId), encodeBusMessage(message))
      .catch((error: unknown) =>
        this.deps.logger.warn({ err: error, documentId: this.documentId }, 'bus publish failed'),
      );
  }

  private handleBusMessage(raw: string): void {
    const message = decodeBusMessage(raw);
    if (!message || message.from === this.deps.instanceId) return;

    try {
      switch (message.kind) {
        case 'update':
          Y.applyUpdate(this.doc, fromBase64(message.update), BUS);
          break;
        case 'awareness':
          awarenessProtocol.applyAwarenessUpdate(this.awareness, fromBase64(message.update), BUS);
          break;
        case 'sync1': {
          // A newly loaded instance asks what we have that it lacks.
          const missing = Y.encodeStateAsUpdate(this.doc, fromBase64(message.stateVector));
          this.publish({ kind: 'update', from: this.deps.instanceId, update: toBase64(missing) });
          const clients = Array.from(this.awareness.getStates().keys());
          if (clients.length > 0) {
            const presence = awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients);
            this.publish({
              kind: 'awareness',
              from: this.deps.instanceId,
              update: toBase64(presence),
            });
          }
          break;
        }
        case 'revoke':
          this.closeConnections(message.userId, message.code);
          break;
      }
    } catch (error) {
      this.deps.logger.warn(
        { err: error, documentId: this.documentId },
        'bad message from another instance',
      );
    }
  }

  // ---- persistence ------------------------------------------------------------------------

  private onPersisted(): void {
    this.failing = false;
    this.rowsSinceCompaction += 1;
    if (this.rowsSinceCompaction >= this.deps.options.compactionThreshold) {
      void this.maybeCompact(this.deps.options.compactionThreshold);
    }
  }

  private onPersistFailure(error: unknown, attempt: number): void {
    this.deps.logger.error(
      { err: error, documentId: this.documentId, attempt },
      'could not persist document updates; will retry',
    );
    this.failing = true;
    const notice = saveFailedMessage();
    for (const connection of this.connections) this.send(connection, notice);
  }

  private async maybeCompact(minRows: number): Promise<void> {
    if (this.compacting || this.rowsSinceCompaction < minRows) return;
    this.compacting = true;
    try {
      const { folded } = await this.deps.updates.compact(this.documentId);
      this.rowsSinceCompaction = folded > 0 ? 1 : 0;
    } catch (error) {
      this.deps.logger.warn({ err: error, documentId: this.documentId }, 'compaction failed');
    } finally {
      this.compacting = false;
    }
  }

  // ---- version history --------------------------------------------------------------------

  private checkVersionDue(): void {
    if (this.restoring || this.closing) return;
    if (thresholdReached(this.updatesSinceVersion, this.deps.options.versionUpdateThreshold)) {
      void this.createAutoVersion();
      return;
    }
    if (this.versionTimer) return;
    const delay = versionDelayMs({
      lastVersionAt: this.lastVersionAt,
      now: this.deps.now(),
      intervalMs: this.deps.options.versionIntervalMs,
    });
    this.versionTimer = setTimeout(() => {
      this.versionTimer = undefined;
      void this.createAutoVersion();
    }, delay);
    this.versionTimer.unref();
  }

  /** Snapshots the document if it changed since the last version. Never throws. */
  private async createAutoVersion(): Promise<void> {
    if (this.versioning || this.restoring || this.updatesSinceVersion === 0) return;
    this.versioning = true;

    // The snapshot and the counters are taken together, before any await, so they agree.
    const snapshot = Y.encodeStateAsUpdate(this.doc);
    const covered = this.updatesSinceVersion;
    const author = this.lastEditorId ?? null;
    const at = this.deps.now();
    try {
      await this.deps.versions.createAuto({
        documentId: this.documentId,
        snapshot,
        createdBy: author,
        createdAt: at,
      });
      this.updatesSinceVersion = Math.max(0, this.updatesSinceVersion - covered);
      this.lastVersionAt = at;
    } catch (error) {
      // Not fatal: the next change checks again, and the content itself is already saved.
      this.deps.logger.warn(
        { err: error, documentId: this.documentId },
        'could not create a version',
      );
    } finally {
      this.versioning = false;
    }
  }

  /**
   * Brings an older version's content back as a forward edit (see replaceContent). The current
   * content is saved as a version in the same step, so nothing is lost by restoring, and the
   * restored state is recorded too. Restores run one at a time.
   */
  restore(input: {
    snapshot: Uint8Array;
    actorId: string;
    sourceVersionId: string;
  }): Promise<{ restoredVersionId: string }> {
    const run = this.restoreChain.then(() => this.runRestore(input));
    this.restoreChain = run.catch(() => undefined);
    return run;
  }

  private async runRestore({
    snapshot,
    actorId,
    sourceVersionId,
  }: {
    snapshot: Uint8Array;
    actorId: string;
    sourceVersionId: string;
  }): Promise<{ restoredVersionId: string }> {
    this.restoring = true;
    try {
      // These three steps run with no await between them: no edit can slip in between capturing the
      // "before" state and replacing it, so whatever was on the page is in the "before" version.
      const before = Y.encodeStateAsUpdate(this.doc);
      replaceContent(this.doc, snapshot, RESTORE);
      const after = Y.encodeStateAsUpdate(this.doc);

      const at = this.deps.now();
      let pair: Awaited<ReturnType<VersionsRepository['createRestorePair']>>;
      try {
        pair = await this.deps.versions.createRestorePair({
          documentId: this.documentId,
          before,
          after,
          actorId,
          restoredFrom: sourceVersionId,
          createdAt: at,
        });
      } catch (error) {
        // The safety copy could not be stored, so put the page back rather than restore without it.
        replaceContent(this.doc, before, RESTORE);
        throw error;
      }

      this.updatesSinceVersion = 0;
      this.lastVersionAt = at;
      await this.queue.flush(); // answer only once the restored content is stored
      return { restoredVersionId: pair.restored.id };
    } finally {
      this.restoring = false;
    }
  }

  // ---- lifecycle --------------------------------------------------------------------------

  private scheduleEvictIfIdle(): void {
    if (this.connections.size > 0 || this.evictTimer || this.closing) return;
    this.evictTimer = setTimeout(() => {
      this.evictTimer = undefined;
      this.deps.onIdle(this);
    }, this.deps.options.evictDelayMs);
    this.evictTimer.unref();
  }

  scheduleEvict(): void {
    this.scheduleEvictIfIdle();
  }

  private cancelEvict(): void {
    if (this.evictTimer) clearTimeout(this.evictTimer);
    this.evictTimer = undefined;
  }

  /**
   * Decides whether the session can be dropped from memory. It can only if nobody is connected and
   * every update is safely in the database; otherwise it stays so those updates are not lost.
   */
  async prepareToClose(): Promise<boolean> {
    if (this.connections.size > 0) return false;
    await this.queue.flush();
    // The last person has left: keep a snapshot of what they leave behind.
    await this.createAutoVersion();
    if (this.connections.size > 0 || this.queue.hasUnsaved) return false;
    this.closing = true;
    return true;
  }

  /** Persists whatever is pending and closes every connection. Used when the server stops. */
  async shutdown(): Promise<void> {
    for (const connection of this.connections) connection.ws.close(1001, 'Server shutting down');
    await this.queue.flush();
    if (this.queue.hasUnsaved) {
      this.deps.logger.error({ documentId: this.documentId }, 'shutting down with unsaved updates');
    }
    await this.createAutoVersion();
    this.closing = true;
    await this.dispose();
  }

  async dispose(): Promise<void> {
    this.closing = true;
    this.cancelEvict();
    if (this.compactionTimer) clearInterval(this.compactionTimer);
    if (this.versionTimer) clearTimeout(this.versionTimer);
    this.versionTimer = undefined;
    this.queue.stop();
    await this.maybeCompact(2);
    await this.unsubscribe?.().catch(() => {});
    this.awareness.destroy();
    this.doc.destroy();
  }

  private send(connection: Connection, message: Uint8Array): void {
    if (connection.ws.readyState !== WebSocket.OPEN) return;
    if (connection.ws.bufferedAmount > this.deps.options.maxBufferedBytes) {
      // A slow or stalled client would otherwise make the server hold ever more memory for it.
      connection.ws.terminate();
      return;
    }
    connection.ws.send(message, { binary: true }, (error) => {
      if (error) connection.ws.terminate();
    });
  }
}
