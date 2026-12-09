import type { Extensions } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import CharacterCount from '@tiptap/extension-character-count';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Table from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import TextAlign from '@tiptap/extension-text-align';
import TextStyle from '@tiptap/extension-text-style';
import Underline from '@tiptap/extension-underline';
import StarterKit from '@tiptap/starter-kit';
import type * as Y from 'yjs';
import { COLLAB_CONTENT_FIELD, userColor } from '@collab/shared';
import type { CollabProvider } from './collab-provider';
import { FontSize } from './font-size';
import { ImageFiles } from './image-files';
import { EditorShortcuts } from './shortcuts';

export interface EditorExtensionOptions {
  /** Owns the Yjs document and keeps it in sync with the server. */
  provider: CollabProvider;
  /** Shown on this user's cursor in other people's windows (the server sets the real identity). */
  user: { id: string; displayName: string };
  editable: boolean;
  onImageFiles: (files: File[], position: number | null) => void;
}

/** Everything that shapes how a document looks and what can be in it, with no collaboration. */
function contentExtensions(editable: boolean): Extensions {
  return [
    StarterKit.configure({
      // Yjs provides undo and redo (per user), so Tiptap's own history must be off.
      history: false,
      heading: { levels: [1, 2, 3] },
      code: false,
      codeBlock: false,
    }),
    Underline,
    Link.configure({
      // While editing, a click places the cursor; when read-only it follows the link.
      openOnClick: !editable,
      autolink: true,
      defaultProtocol: 'https',
      protocols: ['mailto'],
      HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
    }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TextStyle,
    Color,
    FontSize,
    Highlight.configure({ multicolor: true }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    Image.configure({ allowBase64: false }),
  ];
}

export function createExtensions({
  provider,
  user,
  editable,
  onImageFiles,
}: EditorExtensionOptions): Extensions {
  return [
    ...contentExtensions(editable),
    CharacterCount,
    Placeholder.configure({ placeholder: 'Start writing…' }),
    Collaboration.configure({ document: provider.doc, field: COLLAB_CONTENT_FIELD }),
    CollaborationCursor.configure({
      provider,
      user: { name: user.displayName, color: userColor(user.id) },
    }),
    ...(editable ? [ImageFiles.configure({ onFiles: onImageFiles }), EditorShortcuts] : []),
  ];
}

/** For showing an old version: the same content rules, bound to a standalone document. */
export function createPreviewExtensions(doc: Y.Doc): Extensions {
  return [
    ...contentExtensions(false),
    Collaboration.configure({ document: doc, field: COLLAB_CONTENT_FIELD }),
  ];
}
