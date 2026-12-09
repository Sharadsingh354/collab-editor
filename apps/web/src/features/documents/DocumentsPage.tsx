import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { DocumentSummary } from '@collab/shared';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button, FormError } from '@/components/ui';
import { ApiRequestError } from '@/lib/api-client';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { usePageTitle } from '@/lib/use-page-title';
import { DocumentListItem } from './DocumentListItem';
import { useCreateDocument, useDeleteDocument, useDocuments } from './use-documents';

const SEARCH_DELAY_MS = 300;

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiRequestError ? err.message : fallback;
}

export function DocumentsPage() {
  usePageTitle('Documents');
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const query = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);
  const documents = useDocuments(query);
  const create = useCreateDocument();
  const remove = useDeleteDocument();
  const [pendingDelete, setPendingDelete] = useState<DocumentSummary | null>(null);

  const items = documents.data?.pages.flatMap((page) => page.documents) ?? [];
  const isSearching = query !== '';

  function createDocument() {
    create.mutate(undefined, { onSuccess: (document) => navigate(`/documents/${document.id}`) });
  }

  function confirmDelete() {
    if (!pendingDelete) return;
    remove.mutate(pendingDelete.id, { onSuccess: () => setPendingDelete(null) });
  }

  function closeDialog() {
    setPendingDelete(null);
    remove.reset();
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl">Documents</h1>
        <Button type="button" onClick={createDocument} disabled={create.isPending}>
          {create.isPending ? 'Creating…' : 'New document'}
        </Button>
      </div>

      {create.isError && (
        <div className="mt-4">
          <FormError>{errorMessage(create.error, 'Could not create the document.')}</FormError>
        </div>
      )}

      <div className="mt-6">
        <label htmlFor="document-search" className="sr-only">
          Search documents by title
        </label>
        <input
          id="document-search"
          type="search"
          placeholder="Search by title"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="block w-full rounded-md border border-rule bg-white px-3 py-2"
        />
      </div>

      <div className="mt-6" aria-live="polite">
        {documents.isPending && <p className="text-ink-soft">Loading documents…</p>}

        {documents.isError && (
          <div className="space-y-3">
            <FormError>{errorMessage(documents.error, 'Could not load your documents.')}</FormError>
            <Button type="button" variant="secondary" onClick={() => documents.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {documents.isSuccess && items.length === 0 && (
          <div className="rounded-md border border-dashed border-rule px-6 py-12 text-center">
            {isSearching ? (
              <p className="text-ink-soft">No documents match “{query}”.</p>
            ) : (
              <>
                <p className="font-display text-xl">No documents yet</p>
                <p className="mt-1 text-ink-soft">Create your first document to get started.</p>
              </>
            )}
          </div>
        )}

        {items.length > 0 && (
          <ul
            className={`divide-y divide-rule border-y border-rule ${
              documents.isPlaceholderData ? 'opacity-60' : ''
            }`}
          >
            {items.map((document) => (
              <DocumentListItem key={document.id} document={document} onDelete={setPendingDelete} />
            ))}
          </ul>
        )}

        {documents.hasNextPage && (
          <div className="mt-6 text-center">
            <Button
              type="button"
              variant="secondary"
              onClick={() => documents.fetchNextPage()}
              disabled={documents.isFetchingNextPage}
            >
              {documents.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete “${pendingDelete?.title ?? ''}”?`}
        description="It will be removed for everyone who has access. This cannot be undone from the app."
        confirmLabel="Delete"
        pending={remove.isPending}
        pendingLabel="Deleting…"
        error={
          remove.isError ? errorMessage(remove.error, 'Could not delete the document.') : undefined
        }
        onConfirm={confirmDelete}
        onCancel={closeDialog}
      />
    </section>
  );
}
