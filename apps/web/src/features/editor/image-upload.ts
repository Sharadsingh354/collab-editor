import type { Editor } from '@tiptap/react';
import { validateImageFile } from '@collab/shared';
import { ApiRequestError } from '@/lib/api-client';
import { useEditorStore } from './editor-store';
import { uploadsApi } from './uploads-api';

const withoutExtension = (name: string) => name.replace(/\.[^.]+$/, '');

/**
 * Validates, uploads and inserts images one at a time. Failures are reported through the editor
 * store (shown in the status bar) so one bad file never blocks the rest.
 */
export async function uploadAndInsertImages(
  editor: Editor,
  files: File[],
  position: number | null,
): Promise<void> {
  const store = useEditorStore.getState();
  let insertAt = position ?? editor.state.selection.to;

  for (const file of files) {
    const problem = validateImageFile(file);
    if (problem) {
      store.failUpload(`${file.name}: ${problem}`);
      continue;
    }

    store.beginUpload();
    try {
      const url = await uploadsApi.image(file);
      if (!editor.isDestroyed) {
        // The document may have changed while the upload ran, so clamp to a valid position.
        const position = Math.min(insertAt, editor.state.doc.content.size);
        editor
          .chain()
          .focus()
          .insertContentAt(position, {
            type: 'image',
            attrs: { src: url, alt: withoutExtension(file.name) },
          })
          .run();
        insertAt = editor.state.selection.to;
      }
      store.endUpload();
    } catch (err) {
      const reason = err instanceof ApiRequestError ? err.message : 'Upload failed. Try again.';
      store.endUpload(`${file.name}: ${reason}`);
    }
  }
}
