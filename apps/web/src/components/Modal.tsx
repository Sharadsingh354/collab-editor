import { useEffect, useId, useRef, type ReactNode } from 'react';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  size?: 'md' | 'lg';
  children: ReactNode;
}

/** A modal on the native <dialog>: focus is trapped inside and Escape closes it. */
export function Modal({ open, title, onClose, size = 'md', children }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the <dialog> element itself, not its content.
        if (event.target === event.currentTarget) onClose();
      }}
      className={`m-auto w-full rounded-lg bg-paper p-6 text-ink shadow-xl backdrop:bg-black/40 ${
        size === 'lg' ? 'max-w-xl' : 'max-w-md'
      }`}
    >
      <h2 id={titleId} className="font-display text-xl">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </dialog>
  );
}
