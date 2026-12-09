import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import type * as Y from 'yjs';
import { COLLAB_MESSAGE } from '@collab/shared';

// Builders for every message the server sends. The wire format is y-websocket's, plus the save
// messages defined in @collab/shared.

export function syncStep1Message(doc: Y.Doc): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
  syncProtocol.writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

export function updateMessage(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

export function awarenessMessage(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, COLLAB_MESSAGE.awareness);
  encoding.writeVarUint8Array(encoder, update);
  return encoding.toUint8Array(encoder);
}

export function allAwarenessMessage(
  awareness: awarenessProtocol.Awareness,
): Uint8Array | undefined {
  const clients = Array.from(awareness.getStates().keys());
  return clients.length > 0
    ? awarenessMessage(awarenessProtocol.encodeAwarenessUpdate(awareness, clients))
    : undefined;
}

export function saveAckMessage(seq: number): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, COLLAB_MESSAGE.saveAck);
  encoding.writeVarUint(encoder, seq);
  return encoding.toUint8Array(encoder);
}

export function saveFailedMessage(): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, COLLAB_MESSAGE.saveFailed);
  return encoding.toUint8Array(encoder);
}
