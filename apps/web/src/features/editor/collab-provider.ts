import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import {
  COLLAB_MESSAGE,
  COLLAB_WS_PATH,
  WS_CLOSE_FORBIDDEN,
  WS_CLOSE_PERMISSIONS_CHANGED,
  WS_CLOSE_UNAUTHENTICATED,
} from '@collab/shared';
import { ApiRequestError } from '@/lib/api-client';
import { backoffDelay, SaveTracker, type ConnectionState, type SaveState } from './collab-status';

export interface CollabSnapshot {
  connection: ConnectionState;
  /** True once the server has sent the document's current state. */
  synced: boolean;
  save: SaveState;
}

export interface CollabProviderOptions {
  documentId: string;
  /** Fetches a fresh single-use ticket. Called before every connection attempt. */
  getTicket: () => Promise<string>;
  /**
   * The server ended or changed this person's access: 'revoked' (no access any more) or 'changed'
   * (a different role, so the provider reconnects). The page should refetch the document.
   */
  onAccessChanged?: (kind: 'changed' | 'revoked') => void;
}

const SAVE_REQUEST_DELAY_MS = 200;
// React StrictMode unmounts and remounts straight away; waiting a moment before tearing down lets
// the remount reuse this provider instead of losing the document it holds.
const DISPOSE_GRACE_MS = 1_000;
const MAX_TICKET_REJECTIONS = 3;

/**
 * Keeps one Yjs document in sync with the collaboration server over a WebSocket. It reconnects by
 * itself, re-syncs after every reconnection (so edits made while offline are merged, not lost),
 * and tracks when the server has confirmed that changes are saved.
 */
export class CollabProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);

  private ws: WebSocket | undefined;
  private started = false;
  private disposed = false;
  private hasConnected = false;
  private connection: ConnectionState = 'connecting';
  private synced = false;
  private attempt = 0;
  private ticketRejections = 0;
  /** Bumped whenever a pending asynchronous connect should be abandoned. */
  private generation = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private disposeTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly tracker = new SaveTracker();
  private readonly listeners = new Set<() => void>();
  private snapshot: CollabSnapshot;

  constructor(private readonly options: CollabProviderOptions) {
    this.snapshot = this.compute();
    this.doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
  }

  // ---- state for the UI (shaped for useSyncExternalStore) ---------------------------------

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): CollabSnapshot => this.snapshot;

  // ---- lifecycle --------------------------------------------------------------------------

  connect(): void {
    if (this.disposed) return;
    if (this.disposeTimer) clearTimeout(this.disposeTimer);
    this.disposeTimer = undefined;
    if (this.started) return;

    this.started = true;
    this.attempt = 0;
    this.ticketRejections = 0;
    window.addEventListener('online', this.onOnline);
    void this.open();
  }

  disconnect(): void {
    this.started = false;
    this.generation += 1;
    window.removeEventListener('online', this.onOnline);
    this.clearTimers();
    this.closeSocket();
    this.synced = false;
    this.connection = this.hasConnected ? 'disconnected' : 'connecting';
    this.emit();

    this.disposeTimer ??= setTimeout(() => this.dispose(), DISPOSE_GRACE_MS);
  }

  private dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimers();
    this.listeners.clear();
    this.awareness.destroy();
    this.doc.destroy();
  }

  // ---- connecting -------------------------------------------------------------------------

  private async open(): Promise<void> {
    if (!this.started || this.disposed) return;
    const generation = ++this.generation;
    this.setConnection(this.hasConnected ? 'disconnected' : 'connecting');

    let ticket: string;
    try {
      ticket = await this.options.getTicket();
    } catch (error) {
      if (generation !== this.generation || !this.started) return;
      if (error instanceof ApiRequestError && error.status === 401) {
        this.setConnection('signed-out');
      } else if (
        error instanceof ApiRequestError &&
        (error.status === 403 || error.status === 404)
      ) {
        this.setConnection('forbidden');
        this.options.onAccessChanged?.('revoked');
      } else {
        this.scheduleReconnect();
      }
      return;
    }
    if (generation !== this.generation || !this.started) return;

    const ws = new WebSocket(this.socketUrl(ticket));
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.attempt = 0;
      this.ticketRejections = 0;
      this.hasConnected = true;
      this.synced = false;
      this.setConnection('connected');

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
      syncProtocol.writeSyncStep1(encoder, this.doc);
      this.send(encoding.toUint8Array(encoder));
      this.sendAwareness([this.doc.clientID]);
    };

    ws.onmessage = (event: MessageEvent) => {
      if (ws === this.ws && event.data instanceof ArrayBuffer) {
        this.onMessage(new Uint8Array(event.data));
      }
    };

    ws.onclose = (event: CloseEvent) => this.onClose(ws, event.code);
    ws.onerror = () => {
      // Always followed by a close event, which is where reconnection is decided.
    };
  }

  // private socketUrl(ticket: string): string {
  //   const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  //   const id = encodeURIComponent(this.options.documentId);
  //   return `${scheme}//${window.location.host}${COLLAB_WS_PATH}/${id}?ticket=${encodeURIComponent(ticket)}`;
  // }


  private socketUrl(ticket: string): string {
    const wsOrigin =
      import.meta.env.VITE_WS_ORIGIN ||
      `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;

    const id = encodeURIComponent(this.options.documentId);

    return `${wsOrigin}${COLLAB_WS_PATH}/${id}?ticket=${encodeURIComponent(ticket)}`;
  }


  private onClose(ws: WebSocket, code: number): void {
    if (ws !== this.ws) return; // an old socket we already replaced or closed on purpose
    this.ws = undefined;
    this.synced = false;

    // Other people's cursors are stale the moment we lose the connection.
    const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
    awarenessProtocol.removeAwarenessStates(this.awareness, others, this);

    if (!this.started) return;

    if (code === WS_CLOSE_FORBIDDEN) {
      this.setConnection('forbidden');
      this.options.onAccessChanged?.('revoked');
    } else if (code === WS_CLOSE_PERMISSIONS_CHANGED) {
      // Not a failure: the role changed. Reconnect straight away; the new ticket carries the new role.
      this.setConnection('disconnected');
      this.options.onAccessChanged?.('changed');
      this.scheduleReconnect(0);
    } else if (code === WS_CLOSE_UNAUTHENTICATED) {
      // The ticket was refused (expired, or already used). A new one usually fixes it; if the
      // session itself has ended, asking for the ticket answers 401 and we stop.
      this.ticketRejections += 1;
      if (this.ticketRejections > MAX_TICKET_REJECTIONS) {
        this.setConnection('signed-out');
      } else {
        this.setConnection('disconnected');
        this.scheduleReconnect(0);
      }
    } else {
      this.setConnection('disconnected');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(delayMs: number = backoffDelay(this.attempt++)): void {
    if (!this.started || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.open();
    }, delayMs);
  }

  private readonly onOnline = (): void => {
    // The browser says the network is back: do not wait out the backoff timer.
    if (this.started && !this.ws && this.connection === 'disconnected') {
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
      this.attempt = 0;
      void this.open();
    }
  };

  // ---- messages ---------------------------------------------------------------------------

  private onMessage(bytes: Uint8Array): void {
    try {
      const decoder = decoding.createDecoder(bytes);
      switch (decoding.readVarUint(decoder)) {
        case COLLAB_MESSAGE.sync: {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
          const syncType = syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
          if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder));

          if (syncType === syncProtocol.messageYjsSyncStep2 && !this.synced) {
            this.synced = true;
            // The server has answered our state vector, and its own sync request (which came
            // first) has been answered with everything we had. Anything still unconfirmed, such
            // as edits made while offline, can now be saved.
            if (this.tracker.dirty) this.requestSave();
            this.emit();
          }
          break;
        }
        case COLLAB_MESSAGE.awareness:
          awarenessProtocol.applyAwarenessUpdate(
            this.awareness,
            decoding.readVarUint8Array(decoder),
            this,
          );
          break;
        case COLLAB_MESSAGE.saveAck:
          this.tracker.acknowledge(decoding.readVarUint(decoder));
          this.emit();
          break;
        case COLLAB_MESSAGE.saveFailed:
          this.tracker.markFailed();
          this.emit();
          break;
        default:
          break;
      }
    } catch (error) {
      console.error('Ignoring a malformed collaboration message', error);
    }
  }

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this) return; // came from the server; nothing to send back

    this.tracker.markLocalChange();
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
    syncProtocol.writeUpdate(encoder, update);
    this.send(encoding.toUint8Array(encoder));

    this.saveTimer ??= setTimeout(() => {
      this.saveTimer = undefined;
      if (this.synced) this.requestSave();
    }, SAVE_REQUEST_DELAY_MS);
    this.emit();
  };

  private readonly onAwarenessUpdate = (
    changes: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (origin === this) return;
    this.sendAwareness([...changes.added, ...changes.updated, ...changes.removed]);
  };

  private requestSave(): void {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, COLLAB_MESSAGE.saveRequest);
    encoding.writeVarUint(encoder, this.tracker.localVersion);
    this.send(encoding.toUint8Array(encoder));
  }

  private sendAwareness(clients: number[]): void {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, COLLAB_MESSAGE.awareness);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients),
    );
    this.send(encoding.toUint8Array(encoder));
  }

  private send(message: Uint8Array): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(message);
  }

  // ---- helpers ----------------------------------------------------------------------------

  private closeSocket(): void {
    const ws = this.ws;
    this.ws = undefined; // so its close event is recognised as stale and ignored
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000);
  }

  private clearTimers(): void {
    for (const timer of [this.reconnectTimer, this.saveTimer]) {
      if (timer) clearTimeout(timer);
    }
    this.reconnectTimer = undefined;
    this.saveTimer = undefined;
  }

  private setConnection(connection: ConnectionState): void {
    this.connection = connection;
    this.emit();
  }

  private compute(): CollabSnapshot {
    return { connection: this.connection, synced: this.synced, save: this.tracker.state };
  }

  private emit(): void {
    const next = this.compute();
    const previous = this.snapshot;
    if (
      next.connection === previous.connection &&
      next.synced === previous.synced &&
      next.save === previous.save
    ) {
      return;
    }
    this.snapshot = next; // a new object only when something changed, as useSyncExternalStore needs
    for (const listener of this.listeners) listener();
  }
}
