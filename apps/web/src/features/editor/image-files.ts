import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

export interface ImageFilesOptions {
  /** Called with image files that were pasted or dropped; `position` is null for a paste. */
  onFiles: (files: File[], position: number | null) => void;
}

function imagesIn(list: FileList | null | undefined): File[] {
  return list ? Array.from(list).filter((file) => file.type.startsWith('image/')) : [];
}

/** Routes pasted and dropped image files to the upload flow instead of the browser default. */
export const ImageFiles = Extension.create<ImageFilesOptions>({
  name: 'imageFiles',

  addOptions() {
    return { onFiles: () => {} };
  },

  addProseMirrorPlugins() {
    const { onFiles } = this.options;

    return [
      new Plugin({
        key: new PluginKey('imageFiles'),
        props: {
          handlePaste: (_view, event) => {
            const files = imagesIn(event.clipboardData?.files);
            if (files.length === 0) return false;
            event.preventDefault();
            onFiles(files, null);
            return true;
          },
          handleDrop: (view, event, _slice, moved) => {
            if (moved) return false; // moving existing content inside the editor
            const files = imagesIn(event.dataTransfer?.files);
            if (files.length === 0) return false;
            event.preventDefault();
            const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
            onFiles(files, position ?? null);
            return true;
          },
        },
      }),
    ];
  },
});
