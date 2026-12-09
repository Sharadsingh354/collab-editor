import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { can, type PublicUser, type Role } from '@collab/shared';
import { documentsApi } from '@/features/documents/documents-api';
import { detailKey } from '@/features/documents/use-documents';
import { CollabProvider } from './collab-provider';
import { useEditorStore } from './editor-store';
import { createExtensions } from './extensions';
import { ImageDialog } from './ImageDialog';
import { uploadAndInsertImages } from './image-upload';
import { LinkDialog } from './LinkDialog';
import { PresenceBar } from './PresenceBar';
import { StatusBar } from './StatusBar';
import { SyncIndicator } from './SyncIndicator';
import { Toolbar } from './Toolbar';

interface DocumentEditorProps {
  documentId: string;
  /** The signed-in user's role on this document; viewers get a read-only editor. */
  role: Role;
  user: PublicUser;
}

/** Render with `key={documentId}` so switching documents starts from a fresh Y.Doc. */
export function DocumentEditor({ documentId, role, user }: DocumentEditorProps) {
  const editable = can(role, 'edit');
  // Creating the provider does not connect; that happens in the effect below.
  const queryClient = useQueryClient();
  const [provider] = useState(
    () =>
      new CollabProvider({
        documentId,
        getTicket: () => documentsApi.ticket(documentId),
        // When the owner changes someone's role or removes them, refetch the document: a new role
        // switches the editor between editable and read-only, and no access shows "not found".
        onAccessChanged: () =>
          void queryClient.invalidateQueries({ queryKey: detailKey(documentId) }),
      }),
  );

  useEffect(() => {
    provider.connect();
    return () => provider.disconnect();
  }, [provider]);

  const editorRef = useRef<Editor | null>(null);
  const onImageFiles = useCallback((files: File[], position: number | null) => {
    const current = editorRef.current;
    if (current) void uploadAndInsertImages(current, files, position);
  }, []);

  const editor = useEditor(
    {
      extensions: createExtensions({ provider, user, editable, onImageFiles }),
      editable,
      // editorProps: {
      //   attributes: { class: 'editor-content', 'aria-label': 'Document content' },
      // },
      editorProps: {
        attributes: {
          class: 'editor-content',
          // A labelled editing area needs a role that allows a label. A plain div with aria-label
          // is what axe reports as "aria-prohibited-attr".
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Document content',
          ...(editable ? {} : { 'aria-readonly': 'true' }),
        },
      },
    },
    [provider, editable],
  );

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // Dialogs and upload messages belong to this editor; clear them when it goes away.
  useEffect(() => () => useEditorStore.getState().reset(), []);

  if (!editor) return null;

  return (
    <div className="rounded-lg border border-rule bg-white">
      <div className="flex items-center justify-between gap-4 border-b border-rule px-4 py-2">
        <SyncIndicator provider={provider} />
        <PresenceBar provider={provider} selfUserId={user.id} />
      </div>
      {editable ? (
        <Toolbar editor={editor} />
      ) : (
        <p className="border-b border-rule px-4 py-2 text-sm text-ink-soft">
          You have view-only access to this document.
        </p>
      )}
      <EditorContent editor={editor} />
      <StatusBar editor={editor} />
      {editable && (
        <>
          <LinkDialog editor={editor} />
          <ImageDialog editor={editor} />
        </>
      )}
    </div>
  );
}
