/** Pure logic behind the connection and save indicator, so it can be tested without a browser. */

export type ConnectionState =
  | 'connecting' // first connection attempt
  | 'connected'
  | 'disconnected' // connection lost; retrying automatically
  | 'forbidden' // no (longer) any access to this document
  | 'signed-out'; // the session ended

export type SaveState = 'saved' | 'saving' | 'failed';

export interface IndicatorInput {
  connection: ConnectionState;
  /** True once the server has sent us the document's current state. */
  synced: boolean;
  save: SaveState;
}

export interface Indicator {
  label: string;
  tone: 'ok' | 'busy' | 'warn' | 'error';
}

export function describeSync({ connection, synced, save }: IndicatorInput): Indicator {
  switch (connection) {
    case 'forbidden':
      return { label: 'You no longer have access to this document', tone: 'error' };
    case 'signed-out':
      return { label: 'You were signed out. Sign in again to keep editing', tone: 'error' };
    case 'connecting':
      return { label: 'Connecting…', tone: 'busy' };
    case 'disconnected':
      return save === 'saved'
        ? { label: 'Reconnecting…', tone: 'warn' }
        : { label: 'Offline. Changes will sync when you reconnect', tone: 'warn' };
    case 'connected':
      if (!synced) return { label: 'Syncing…', tone: 'busy' };
      if (save === 'failed') return { label: 'Could not save. Retrying…', tone: 'error' };
      if (save === 'saving') return { label: 'Saving…', tone: 'busy' };
      return { label: 'Saved', tone: 'ok' };
  }
}

/**
 * Tracks which of this client's changes the server has confirmed are stored. Every local change
 * bumps `localVersion`; a save request carries the version it covers, and the server's
 * acknowledgement moves `ackedVersion` up to it. Changes made after a request keep the state at
 * "saving" until the next acknowledgement.
 */
export class SaveTracker {
  private local = 0;
  private acked = 0;
  private failed = false;

  get localVersion(): number {
    return this.local;
  }

  get dirty(): boolean {
    return this.local > this.acked;
  }

  get state(): SaveState {
    if (!this.dirty) return 'saved';
    return this.failed ? 'failed' : 'saving';
  }

  markLocalChange(): void {
    this.local += 1;
  }

  acknowledge(version: number): void {
    if (version > this.acked) this.acked = version;
    if (!this.dirty) this.failed = false;
  }

  markFailed(): void {
    this.failed = true;
  }
}

const BACKOFF_BASE_MS = 500;
const BACKOFF_MAX_MS = 15_000;

/** Exponential backoff with ±25% jitter, so many clients do not reconnect in lockstep. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const exponential = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
  return Math.round(exponential * (0.75 + random() * 0.5));
}
