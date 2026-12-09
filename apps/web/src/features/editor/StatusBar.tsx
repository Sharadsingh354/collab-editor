import type { Editor } from '@tiptap/react';
import { useEditorStore } from './editor-store';

export function StatusBar({ editor }: { editor: Editor }) {
  const pendingUploads = useEditorStore((state) => state.pendingUploads);
  const uploadError = useEditorStore((state) => state.uploadError);
  const clearUploadError = useEditorStore((state) => state.clearUploadError);

  const words = editor.storage.characterCount.words() as number;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule px-4 py-2 text-sm text-ink-soft">
      <div role="status" aria-live="polite">
        {pendingUploads > 0 && (
          <span>
            {pendingUploads === 1 ? 'Uploading image…' : `Uploading ${pendingUploads} images…`}
          </span>
        )}
        {pendingUploads === 0 && uploadError && (
          <span className="text-down">
            {uploadError}{' '}
            <button
              type="button"
              onClick={clearUploadError}
              className="underline underline-offset-4"
            >
              Dismiss
            </button>
          </span>
        )}
      </div>
      <span>
        {words} {words === 1 ? 'word' : 'words'}
      </span>
    </div>
  );
}
