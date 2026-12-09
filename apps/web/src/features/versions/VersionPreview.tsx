import { useMemo } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import * as Y from 'yjs';
import { createPreviewExtensions } from '@/features/editor/extensions';

function bytesFromBase64(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/** A read-only view of one version, rendered with the same editor the document uses. */
export function VersionPreview({ snapshot }: { snapshot: string }) {
  // A standalone document that never connects to anything, so viewing a version changes nothing.
  const doc = useMemo(() => {
    const standalone = new Y.Doc();
    Y.applyUpdate(standalone, bytesFromBase64(snapshot));
    return standalone;
  }, [snapshot]);

  const editor = useEditor(
    {
      extensions: createPreviewExtensions(doc),
      editable: false,
      // editorProps: { attributes: { class: 'editor-content', 'aria-label': 'Version preview' } },
        editorProps: {
        attributes: {
          class: 'editor-content',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-readonly': 'true',
          'aria-label': 'Version preview',
        },
      },
    },
    [doc],
  );

  if (!editor) return null;
  return (
    <div className="rounded-lg border border-rule bg-white">
      <EditorContent editor={editor} />
    </div>
  );
}
