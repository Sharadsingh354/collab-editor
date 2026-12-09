import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { can, renameDocumentSchema, type DocumentSummary } from '@collab/shared';
import { Button, Field } from '@/components/ui';
import { ApiRequestError } from '@/lib/api-client';
import { formatRelative } from '@/lib/dates';
import { useRenameDocument } from './use-documents';

const ROLE_LABELS = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' } as const;

interface DocumentListItemProps {
  document: DocumentSummary;
  onDelete: (document: DocumentSummary) => void;
}

export function DocumentListItem({ document, onDelete }: DocumentListItemProps) {
  const rename = useRenameDocument();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(document.title);
  const [error, setError] = useState<string | undefined>();

  const canRename = can(document.role, 'edit');
  const canDelete = can(document.role, 'delete');

  function startEditing() {
    setTitle(document.title);
    setError(undefined);
    setEditing(true);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = renameDocumentSchema.safeParse({ title });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (parsed.data.title === document.title) {
      setEditing(false);
      return;
    }
    rename.mutate(
      { id: document.id, title: parsed.data.title },
      {
        onSuccess: () => setEditing(false),
        onError: (err) =>
          setError(err instanceof ApiRequestError ? err.message : 'Could not rename. Try again.'),
      },
    );
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-4">
      {editing ? (
        <form onSubmit={submit} noValidate className="flex flex-1 items-start gap-2">
          <div className="flex-1">
            <Field
              label="Document title"
              value={title}
              autoFocus
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && setEditing(false)}
              error={error}
            />
          </div>
          <Button type="submit" disabled={rename.isPending} className="mt-6">
            Save
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="mt-6"
            onClick={() => setEditing(false)}
          >
            Cancel
          </Button>
        </form>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <Link
              to={`/documents/${document.id}`}
              className="block truncate font-medium underline-offset-4 hover:underline"
            >
              {document.title}
            </Link>
            <p className="mt-1 text-sm text-ink-soft">
              Edited {formatRelative(document.updatedAt)}
              {document.role !== 'owner' &&
                ` · Shared by ${document.owner.displayName} · ${ROLE_LABELS[document.role]}`}
            </p>
          </div>
          <div className="flex gap-2">
            {canRename && (
              <Button
                type="button"
                variant="secondary"
                className="px-3 py-1 text-sm"
                onClick={startEditing}
                aria-label={`Rename ${document.title}`}
              >
                Rename
              </Button>
            )}
            {canDelete && (
              <Button
                type="button"
                variant="secondary"
                className="px-3 py-1 text-sm"
                onClick={() => onDelete(document)}
                aria-label={`Delete ${document.title}`}
              >
                Delete
              </Button>
            )}
          </div>
        </>
      )}
    </li>
  );
}
