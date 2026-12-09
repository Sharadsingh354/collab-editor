import { useEffect, useState, type FormEvent } from 'react';
import type { Editor } from '@tiptap/react';
import { Modal } from '@/components/Modal';
import { Button, Field } from '@/components/ui';
import { normalizeLinkUrl } from '@/lib/urls';
import { useEditorStore } from './editor-store';

export function LinkDialog({ editor }: { editor: Editor }) {
  const open = useEditorStore((state) => state.dialog === 'link');
  const closeDialog = useEditorStore((state) => state.closeDialog);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();

  const hasLink = open && editor.isActive('link');

  useEffect(() => {
    if (!open) return;
    const current = editor.getAttributes('link').href as string | undefined;
    setValue(current ?? '');
    setError(undefined);
  }, [open, editor]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const href = normalizeLinkUrl(value);
    if (!href) {
      setError('Enter a web address such as https://example.com, or an email address.');
      return;
    }

    const noSelection = editor.state.selection.empty;
    if (noSelection && !editor.isActive('link')) {
      // Nothing is selected, so there is no text to link: insert the address itself as the link.
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: value.trim(),
          marks: [{ type: 'link', attrs: { href } }],
        })
        .run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
    closeDialog();
  }

  function removeLink() {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    closeDialog();
  }

  return (
    <Modal open={open} title={hasLink ? 'Edit link' : 'Add link'} onClose={closeDialog}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field
          label="Web address"
          value={value}
          autoFocus
          placeholder="https://"
          onChange={(event) => setValue(event.target.value)}
          error={error}
        />
        <div className="flex justify-between gap-3">
          <div>
            {hasLink && (
              <Button type="button" variant="secondary" onClick={removeLink}>
                Remove link
              </Button>
            )}
          </div>
          <div className="flex gap-3">
            <Button type="button" variant="secondary" onClick={closeDialog}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
