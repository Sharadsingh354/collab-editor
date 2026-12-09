import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { can } from '@collab/shared';
import { Button } from '@/components/ui';
import { ShareDialog } from '@/features/sharing/ShareDialog';
import { useVersions } from '@/features/versions/use-versions';
import { VersionHistoryPanel } from '@/features/versions/VersionHistoryPanel';
import { VersionViewer } from '@/features/versions/VersionViewer';
import { useCurrentUser } from '@/features/auth/use-auth';
import { DocumentEditor } from '@/features/editor/DocumentEditor';
import { ApiRequestError } from '@/lib/api-client';
import { usePageTitle } from '@/lib/use-page-title';
import { useDocument } from './use-documents';

const ROLE_LABELS = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' } as const;

export function DocumentPage() {
  const { documentId = '' } = useParams();
  const { data: document, isPending, error } = useDocument(documentId);
  const { data: user } = useCurrentUser();
  const [sharing, setSharing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const versions = useVersions(documentId, historyOpen);
  usePageTitle(document?.title ?? 'Document');

  const back = (
    <Link to="/" className="text-sm underline underline-offset-4">
      ← All documents
    </Link>
  );

  if (isPending || !user) return <p className="text-ink-soft">Loading document…</p>;

  if (error || !document) {
    const notFound = error instanceof ApiRequestError && error.status === 404;
    return (
      <section>
        {back}
        <h1 className="mt-4 font-display text-3xl">
          {notFound ? 'Document not found' : 'Could not open the document'}
        </h1>
        <p className="mt-2 text-ink-soft">
          {notFound
            ? 'It may have been deleted, or you may not have access to it.'
            : 'Check your connection and reload the page.'}
        </p>
      </section>
    );
  }

  return (
    <section>
      {back}
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">{document.title}</h1>
          <p className="mt-1 text-sm text-ink-soft">Your role: {ROLE_LABELS[document.role]}</p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            aria-pressed={historyOpen}
            onClick={() => {
              setHistoryOpen(!historyOpen);
              setSelectedVersionId(null);
            }}
          >
            History
          </Button>
          {can(document.role, 'share') && (
            <Button type="button" onClick={() => setSharing(true)}>
              Share
            </Button>
          )}
        </div>
      </div>
      {can(document.role, 'share') && (
        <ShareDialog document={document} open={sharing} onClose={() => setSharing(false)} />
      )}
      <div
        className={`mt-6 ${historyOpen ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6' : ''}`}
      >
        <div>
          {selectedVersionId && (
            <VersionViewer
              documentId={document.id}
              role={document.role}
              versionId={selectedVersionId}
              versions={versions.data ?? []}
              onClose={() => setSelectedVersionId(null)}
            />
          )}
          {/* Kept mounted (just hidden) while previewing, so the live connection and presence stay up. */}
          <div className={selectedVersionId ? 'hidden' : ''}>
            <DocumentEditor
              key={document.id}
              documentId={document.id}
              role={document.role}
              user={user}
            />
          </div>
        </div>
        {historyOpen && (
          <div className="mt-6 lg:mt-0">
            <VersionHistoryPanel
              documentId={document.id}
              selectedId={selectedVersionId}
              onSelect={setSelectedVersionId}
              onClose={() => {
                setHistoryOpen(false);
                setSelectedVersionId(null);
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
