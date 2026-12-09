import { Extension } from '@tiptap/core';
import { useEditorStore } from './editor-store';

/** Shortcuts that are not built into Tiptap. Bold, italic, undo and the rest come with it. */
export const EditorShortcuts = Extension.create({
  name: 'editorShortcuts',

  addKeyboardShortcuts() {
    return {
      'Mod-k': () => {
        useEditorStore.getState().openDialog('link');
        return true;
      },
    };
  },
});
