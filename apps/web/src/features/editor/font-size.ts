import { Extension } from '@tiptap/core';
import { sanitizeFontSize } from './formatting-options';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    fontSize: {
      setFontSize: (size: string) => ReturnType;
      unsetFontSize: () => ReturnType;
    };
  }
}

/** Font size as an attribute on the textStyle mark (Tiptap has no built-in font-size extension). */
export const FontSize = Extension.create({
  name: 'fontSize',

  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element) => sanitizeFontSize(element.style.fontSize),
            renderHTML: (attributes) => {
              const size = sanitizeFontSize(attributes.fontSize as string | null);
              return size ? { style: `font-size: ${size}` } : {};
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setFontSize:
        (size) =>
        ({ chain }) => {
          const safe = sanitizeFontSize(size);
          return safe ? chain().setMark('textStyle', { fontSize: safe }).run() : false;
        },
      unsetFontSize:
        () =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run(),
    };
  },
});
