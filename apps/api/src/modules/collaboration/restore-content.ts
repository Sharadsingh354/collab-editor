import * as Y from 'yjs';
import { COLLAB_CONTENT_FIELD } from '@collab/shared';

/**
 * Replaces the editor content of `doc` with the content held in `snapshot`, as one ordinary edit.
 *
 * It does not swap the document or rewind it. The old content is deleted and fresh copies of the
 * snapshot's content are inserted, inside a single transaction, so to everyone connected it looks
 * like someone cleared the page and pasted the old version in: it syncs like any other change and
 * is itself recorded in history. A snapshot that cannot be read throws before anything changes.
 */
export function replaceContent(doc: Y.Doc, snapshot: Uint8Array, origin: unknown): void {
  const source = new Y.Doc();
  try {
    Y.applyUpdate(source, snapshot);
    const copies = source
      .getXmlFragment(COLLAB_CONTENT_FIELD)
      .toArray()
      .map((node) => node.clone()) as Array<Y.XmlElement | Y.XmlText>;

    const target = doc.getXmlFragment(COLLAB_CONTENT_FIELD);
    doc.transact(() => {
      target.delete(0, target.length);
      target.insert(0, copies);
    }, origin);
  } finally {
    source.destroy();
  }
}
