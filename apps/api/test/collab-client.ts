import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { WebSocket } from 'ws';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { COLLAB_MESSAGE } from '@collab/shared';
import request from 'supertest';
import { WEB_ORIGIN, type TestContext, type TestUser } from './helpers';

/** Polls until `condition` holds, failing the test with a clear message if it never does. */
export async function until(
  condition: () => boolean | Promise<boolean>,
  { timeoutMs = 4_000, label = 'condition' } = {},
): Promise<void> {
  const started = Date.now();
  while (!(await condition())) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * A minimal collaboration client for tests: the same protocol as the browser provider, without
 * reconnection logic, so each test controls exactly when it connects and disconnects.
 */
export class TestClient {
  readonly doc: Y.Doc;
  readonly awareness: awarenessProtocol.Awareness;
  synced = false;
  closed: { code: number; reason: string } | undefined;
  failedNotices = 0;

  private ws: WebSocket | undefined;
  private seq = 0;
  private ackedSeq = 0;

  constructor(doc: Y.Doc = new Y.Doc()) {
    this.doc = doc;
    this.awareness = new awarenessProtocol.Awareness(doc);

    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
      syncProtocol.writeUpdate(encoder, update);
      this.send(encoding.toUint8Array(encoder));
    });

    this.awareness.on(
      'update',
      (changes: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (origin === this) return;
        const changed = [...changes.added, ...changes.updated, ...changes.removed];
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, COLLAB_MESSAGE.awareness);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed),
        );
        this.send(encoding.toUint8Array(encoder));
      },
    );
  }

  get text(): Y.Text {
    return this.doc.getText('content');
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  open(url: string, origin: string = WEB_ORIGIN): void {
    this.synced = false;
    this.closed = undefined;
    const ws = new WebSocket(url, { headers: { Origin: origin } });
    this.ws = ws;

    ws.on('open', () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
      syncProtocol.writeSyncStep1(encoder, this.doc);
      this.send(encoding.toUint8Array(encoder));
    });
    ws.on('message', (data: Buffer) => this.onMessage(new Uint8Array(data)));
    ws.on('close', (code: number, reason: Buffer) => {
      this.closed = { code, reason: reason.toString() };
    });
    ws.on('error', () => {
      // A failed handshake also produces a close event, which is what tests assert on.
    });
  }

  /** Resolves once the server has confirmed everything sent so far is stored in the database. */
  async save(): Promise<void> {
    const seq = ++this.seq;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, COLLAB_MESSAGE.saveRequest);
    encoding.writeVarUint(encoder, seq);
    this.send(encoding.toUint8Array(encoder));
    await until(() => this.ackedSeq >= seq, { label: `save acknowledgement ${seq}` });
  }

  /** Sends bytes as they are, for tests that misbehave on purpose. */
  sendRaw(message: Uint8Array): void {
    this.send(message);
  }

  disconnect(): void {
    this.ws?.close();
  }

  dispose(): void {
    this.ws?.terminate();
    this.awareness.destroy();
    this.doc.destroy();
  }

  private send(message: Uint8Array): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(message);
  }

  private onMessage(bytes: Uint8Array): void {
    const decoder = decoding.createDecoder(bytes);
    const type = decoding.readVarUint(decoder);

    if (type === COLLAB_MESSAGE.sync) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, COLLAB_MESSAGE.sync);
      const syncType = syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
      if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder));
      if (syncType === syncProtocol.messageYjsSyncStep2) this.synced = true;
    } else if (type === COLLAB_MESSAGE.awareness) {
      awarenessProtocol.applyAwarenessUpdate(
        this.awareness,
        decoding.readVarUint8Array(decoder),
        this,
      );
    } else if (type === COLLAB_MESSAGE.saveAck) {
      this.ackedSeq = Math.max(this.ackedSeq, decoding.readVarUint(decoder));
    } else if (type === COLLAB_MESSAGE.saveFailed) {
      this.failedNotices += 1;
    }
  }
}

/** Gets a ticket through the real API and opens a connected client (waits for sync or close). */
export async function joinDocument(
  app: TestContext['app'],
  port: number,
  as: TestUser,
  documentId: string,
): Promise<TestClient> {
  const res = await request(app)
    .post(`/api/documents/${documentId}/ticket`)
    .set('Cookie', as.cookie);
  if (res.status !== 200) throw new Error(`ticket request failed: ${res.status}`);

  const client = new TestClient();
  client.open(`ws://127.0.0.1:${port}/collaboration/${documentId}?ticket=${res.body.ticket}`);
  await until(() => client.synced || client.closed !== undefined, { label: 'sync or close' });
  return client;
}

// ---- helpers for the editor's real document shape (an XML fragment of paragraphs) ----------

/** Appends a paragraph, the way the editor would. */
export function addParagraph(doc: Y.Doc, text: string): void {
  const fragment = doc.getXmlFragment('content');
  const paragraph = new Y.XmlElement('paragraph');
  const content = new Y.XmlText();
  content.insert(0, text);
  paragraph.insert(0, [content]);
  fragment.insert(fragment.length, [paragraph]);
}

/** The document's content as XML, e.g. `<paragraph>one</paragraph><paragraph>two</paragraph>`. */
export function contentOf(doc: Y.Doc): string {
  return doc.getXmlFragment('content').toString();
}

/** The content held in a version's base64 snapshot. */
export function snapshotContent(base64: string): string {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(Buffer.from(base64, 'base64')));
  const content = contentOf(doc);
  doc.destroy();
  return content;
}
