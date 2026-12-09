import type { Redis } from 'ioredis';

/**
 * Carries traffic between collaboration server instances. Each document has a channel; an instance
 * subscribes while it holds that document in memory. A bus delivers a message to every subscriber
 * on the channel, including the publisher's own, so subscribers drop messages from themselves.
 */
export interface Bus {
  publish(channel: string, message: string): Promise<void>;
  /** Returns a function that unsubscribes this handler. */
  subscribe(channel: string, handler: (message: string) => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

export const docChannel = (documentId: string) => `collab:doc:${documentId}`;

/** Messages exchanged on a document channel. Binary payloads travel as base64. */
export type BusMessage =
  | { kind: 'update'; from: string; update: string }
  | { kind: 'awareness'; from: string; update: string }
  | { kind: 'sync1'; from: string; stateVector: string }
  | { kind: 'revoke'; from: string; userId?: string; code?: number };

export function encodeBusMessage(message: BusMessage): string {
  return JSON.stringify(message);
}

/** Parses a bus message, returning undefined for anything malformed (never throws). */
export function decodeBusMessage(raw: string): BusMessage | undefined {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return undefined;
    const message = value as Record<string, unknown>;
    if (typeof message.from !== 'string') return undefined;

    switch (message.kind) {
      case 'update':
      case 'awareness':
        return typeof message.update === 'string'
          ? { kind: message.kind, from: message.from, update: message.update }
          : undefined;
      case 'sync1':
        return typeof message.stateVector === 'string'
          ? { kind: 'sync1', from: message.from, stateVector: message.stateVector }
          : undefined;
      case 'revoke': {
        const { userId, code } = message;
        const validUser = typeof userId === 'string' || userId === undefined;
        // Only application close codes (4000-4999) may be requested over the bus.
        const validCode =
          code === undefined ||
          (typeof code === 'number' && Number.isInteger(code) && code >= 4000 && code <= 4999);
        return validUser && validCode
          ? {
              kind: 'revoke',
              from: message.from,
              ...(userId ? { userId } : {}),
              ...(code !== undefined ? { code } : {}),
            }
          : undefined;
      }
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

/** A bus inside one process. Used by tests, and by a deployment that runs a single instance. */
export function createInProcessBus(): Bus {
  const handlers = new Map<string, Set<(message: string) => void>>();

  return {
    async publish(channel, message) {
      for (const handler of [...(handlers.get(channel) ?? [])]) {
        // Deliver asynchronously, like a real network would.
        queueMicrotask(() => handler(message));
      }
    },
    async subscribe(channel, handler) {
      const set = handlers.get(channel) ?? new Set();
      set.add(handler);
      handlers.set(channel, set);
      return async () => {
        set.delete(handler);
      };
    },
    async close() {
      handlers.clear();
    },
  };
}

/**
 * A bus over Redis pub/sub. A connection in subscriber mode cannot publish, so this takes two:
 * `publisher` (the normal client) and `subscriber` (a dedicated duplicate).
 */
export function createRedisBus(publisher: Redis, subscriber: Redis): Bus {
  const handlers = new Map<string, Set<(message: string) => void>>();

  subscriber.on('message', (channel: string, message: string) => {
    for (const handler of [...(handlers.get(channel) ?? [])]) handler(message);
  });

  return {
    async publish(channel, message) {
      await publisher.publish(channel, message);
    },

    async subscribe(channel, handler) {
      let set = handlers.get(channel);
      if (!set) {
        set = new Set();
        handlers.set(channel, set);
        await subscriber.subscribe(channel);
      }
      set.add(handler);

      return async () => {
        const current = handlers.get(channel);
        if (!current) return;
        current.delete(handler);
        if (current.size === 0) {
          handlers.delete(channel);
          await subscriber.unsubscribe(channel);
        }
      };
    },

    async close() {
      handlers.clear();
      subscriber.disconnect();
    },
  };
}
