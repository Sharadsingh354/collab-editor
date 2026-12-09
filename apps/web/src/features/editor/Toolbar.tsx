import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { Editor } from '@tiptap/react';
import { DEFAULT_FONT_SIZE, FONT_SIZES, HIGHLIGHT_COLORS, TEXT_COLORS } from './formatting-options';
import { useEditorStore } from './editor-store';
import { nextToolbarIndex } from './toolbar-navigation';

const MOD =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

interface ToolButtonProps {
  label: string;
  shortcut?: string;
  /** Set for toggles (bold, lists...) so assistive technology announces the state. */
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}

function ToolButton({ label, shortcut, pressed, disabled, onClick, children }: ToolButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={pressed}
      disabled={disabled}
      // Keep the editor's selection: a button press must not steal focus from the text.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`min-w-8 rounded px-2 py-1 text-sm hover:bg-paper disabled:cursor-not-allowed disabled:opacity-40 ${
        pressed ? 'bg-paper font-semibold ring-1 ring-ink' : ''
      }`}
    >
      {children}
    </button>
  );
}

interface ToolSelectProps {
  label: string;
  value: string;
  options: ReadonlyArray<{ label: string; value: string }>;
  onChange: (value: string) => void;
}

function ToolSelect({ label, value, options, onChange }: ToolSelectProps) {
  return (
    <select
      aria-label={label}
      title={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="rounded border border-rule bg-white px-1 py-1 text-sm"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

const Separator = () => <span aria-hidden="true" className="mx-1 h-5 w-px bg-rule" />;

const BLOCK_OPTIONS = [
  { label: 'Paragraph', value: 'p' },
  { label: 'Heading 1', value: 'h1' },
  { label: 'Heading 2', value: 'h2' },
  { label: 'Heading 3', value: 'h3' },
];

const SIZE_OPTIONS = FONT_SIZES.map((size) => ({
  label: size === DEFAULT_FONT_SIZE ? `${size} (default)` : size,
  value: size === DEFAULT_FONT_SIZE ? '' : size,
}));

const TEXT_COLOR_OPTIONS = TEXT_COLORS.map(({ name, value }) => ({ label: name, value }));
const HIGHLIGHT_OPTIONS = HIGHLIGHT_COLORS.map(({ name, value }) => ({ label: name, value }));

function blockValue(editor: Editor): string {
  for (const level of [1, 2, 3]) {
    if (editor.isActive('heading', { level })) return `h${level}`;
  }
  return 'p';
}

function alignment(editor: Editor): 'left' | 'center' | 'right' | 'justify' {
  for (const value of ['center', 'right', 'justify'] as const) {
    if (editor.isActive({ textAlign: value })) return value;
  }
  return 'left';
}

export function Toolbar({ editor }: { editor: Editor }) {
  const openDialog = useEditorStore((state) => state.openDialog);
  const inTable = editor.isActive('table');
  const align = alignment(editor);
  const run = () => editor.chain().focus();

  // The toolbar's buttons form one Tab stop; arrow keys, Home and End move between them. (Selects
  // stay in the normal Tab order because left and right arrows already change their value.)
  const toolbarRef = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLButtonElement | null>(null);
  const buttons = () =>
    Array.from(
      toolbarRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
    );

  useEffect(() => {
    const items = buttons();
    const active =
      lastFocused.current && items.includes(lastFocused.current) ? lastFocused.current : items[0];
    for (const item of items) item.tabIndex = item === active ? 0 : -1;
  });

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!(event.target instanceof HTMLButtonElement)) return;
    const items = buttons();
    const next = nextToolbarIndex(event.key, items.indexOf(event.target), items.length);
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label="Formatting"
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        if (event.target instanceof HTMLButtonElement) lastFocused.current = event.target;
      }}
      className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b border-rule bg-white px-2 py-2"
    >
      <ToolButton
        label="Undo"
        shortcut={`${MOD}Z`}
        disabled={!editor.can().undo()}
        onClick={() => run().undo().run()}
      >
        Undo
      </ToolButton>
      <ToolButton
        label="Redo"
        shortcut={`${MOD}Shift+Z`}
        disabled={!editor.can().redo()}
        onClick={() => run().redo().run()}
      >
        Redo
      </ToolButton>

      <Separator />

      <ToolSelect
        label="Text style"
        value={blockValue(editor)}
        options={BLOCK_OPTIONS}
        onChange={(value) => {
          if (value === 'p') run().setParagraph().run();
          else
            run()
              .setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 })
              .run();
        }}
      />
      <ToolSelect
        label="Font size"
        value={(editor.getAttributes('textStyle').fontSize as string | undefined) ?? ''}
        options={SIZE_OPTIONS}
        onChange={(value) => (value ? run().setFontSize(value).run() : run().unsetFontSize().run())}
      />

      <Separator />

      <ToolButton
        label="Bold"
        shortcut={`${MOD}B`}
        pressed={editor.isActive('bold')}
        onClick={() => run().toggleBold().run()}
      >
        <strong>B</strong>
      </ToolButton>
      <ToolButton
        label="Italic"
        shortcut={`${MOD}I`}
        pressed={editor.isActive('italic')}
        onClick={() => run().toggleItalic().run()}
      >
        <em>I</em>
      </ToolButton>
      <ToolButton
        label="Underline"
        shortcut={`${MOD}U`}
        pressed={editor.isActive('underline')}
        onClick={() => run().toggleUnderline().run()}
      >
        <span className="underline">U</span>
      </ToolButton>
      <ToolButton
        label="Strikethrough"
        shortcut={`${MOD}Shift+X`}
        pressed={editor.isActive('strike')}
        onClick={() => run().toggleStrike().run()}
      >
        <span className="line-through">S</span>
      </ToolButton>

      <ToolSelect
        label="Text color"
        value={(editor.getAttributes('textStyle').color as string | undefined) ?? ''}
        options={TEXT_COLOR_OPTIONS}
        onChange={(value) => (value ? run().setColor(value).run() : run().unsetColor().run())}
      />
      <ToolSelect
        label="Highlight color"
        value={(editor.getAttributes('highlight').color as string | undefined) ?? ''}
        options={HIGHLIGHT_OPTIONS}
        onChange={(value) =>
          value ? run().setHighlight({ color: value }).run() : run().unsetHighlight().run()
        }
      />

      <Separator />

      {(['left', 'center', 'right', 'justify'] as const).map((value) => (
        <ToolButton
          key={value}
          label={`Align ${value}`}
          pressed={align === value}
          onClick={() => run().setTextAlign(value).run()}
        >
          {value === 'left'
            ? 'Left'
            : value === 'center'
              ? 'Center'
              : value === 'right'
                ? 'Right'
                : 'Justify'}
        </ToolButton>
      ))}

      <Separator />

      <ToolButton
        label="Bulleted list"
        shortcut={`${MOD}Shift+8`}
        pressed={editor.isActive('bulletList')}
        onClick={() => run().toggleBulletList().run()}
      >
        Bullets
      </ToolButton>
      <ToolButton
        label="Numbered list"
        shortcut={`${MOD}Shift+7`}
        pressed={editor.isActive('orderedList')}
        onClick={() => run().toggleOrderedList().run()}
      >
        Numbers
      </ToolButton>
      <ToolButton
        label="Quote"
        shortcut={`${MOD}Shift+B`}
        pressed={editor.isActive('blockquote')}
        onClick={() => run().toggleBlockquote().run()}
      >
        Quote
      </ToolButton>
      <ToolButton label="Horizontal rule" onClick={() => run().setHorizontalRule().run()}>
        Rule
      </ToolButton>

      <Separator />

      <ToolButton
        label="Link"
        shortcut={`${MOD}K`}
        pressed={editor.isActive('link')}
        onClick={() => openDialog('link')}
      >
        Link
      </ToolButton>
      <ToolButton label="Insert image" onClick={() => openDialog('image')}>
        Image
      </ToolButton>
      <ToolButton
        label="Insert table"
        onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
      >
        Table
      </ToolButton>

      {inTable && (
        <div className="flex basis-full flex-wrap items-center gap-1 border-t border-rule pt-2">
          <span className="px-1 text-sm text-ink-soft">Table:</span>
          <ToolButton label="Add row below" onClick={() => run().addRowAfter().run()}>
            Add row
          </ToolButton>
          <ToolButton label="Add column after" onClick={() => run().addColumnAfter().run()}>
            Add column
          </ToolButton>
          <ToolButton label="Delete row" onClick={() => run().deleteRow().run()}>
            Delete row
          </ToolButton>
          <ToolButton label="Delete column" onClick={() => run().deleteColumn().run()}>
            Delete column
          </ToolButton>
          <ToolButton label="Delete table" onClick={() => run().deleteTable().run()}>
            Delete table
          </ToolButton>
        </div>
      )}
    </div>
  );
}
