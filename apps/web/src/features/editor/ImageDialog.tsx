import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Editor } from '@tiptap/react';
import { IMAGE_MIME_TYPES } from '@collab/shared';
import { Modal } from '@/components/Modal';
import { Button, Field } from '@/components/ui';
import { normalizeImageUrl } from '@/lib/urls';
import { useEditorStore } from './editor-store';
import { uploadAndInsertImages } from './image-upload';

export function ImageDialog({ editor }: { editor: Editor }) {
  const open = useEditorStore((state) => state.dialog === 'image');
  const closeDialog = useEditorStore((state) => state.closeDialog);
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (open) {
      setUrl('');
      setError(undefined);
    }
  }, [open]);

  function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ''; // lets the same file be chosen again later
    if (files.length === 0) return;
    // Progress and errors show in the editor's status bar, so the dialog can close right away.
    closeDialog();
    void uploadAndInsertImages(editor, files, null);
  }

  function insertByLink(event: FormEvent) {
    event.preventDefault();
    const src = normalizeImageUrl(url);
    if (!src) {
      setError('Enter an image address that starts with https://');
      return;
    }
    editor.chain().focus().setImage({ src, alt: '' }).run();
    closeDialog();
  }

  return (
    <Modal open={open} title="Insert image" onClose={closeDialog}>
      <div className="space-y-6">
        <div>
          <label htmlFor="image-file" className="block text-sm font-medium">
            Upload from your computer
          </label>
          <input
            id="image-file"
            type="file"
            multiple
            accept={IMAGE_MIME_TYPES.join(',')}
            onChange={chooseFiles}
            className="mt-1 block w-full text-sm"
          />
          <p className="mt-1 text-sm text-ink-soft">PNG, JPEG, WebP or GIF, up to 5 MB each.</p>
        </div>

        <form onSubmit={insertByLink} noValidate className="space-y-3">
          <Field
            label="Or insert by link"
            value={url}
            placeholder="https://"
            onChange={(event) => setUrl(event.target.value)}
            error={error}
          />
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={closeDialog}>
              Cancel
            </Button>
            <Button type="submit">Insert</Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
