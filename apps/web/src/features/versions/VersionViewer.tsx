import { useState } from 'react';
import { can, type Role, type VersionSummary } from '@collab/shared';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button, FormError } from '@/components/ui';
import { ApiRequestError } from '@/lib/api-client';
import { useRestoreVersion, useVersionDetail } from './use-versions';
import { VersionPreview } from './VersionPreview';
import { describeVersion } from './version-labels';

interface VersionViewerProps {
  documentId: string;
  role: Role;
  versionId: string;
  versions: VersionSummary[];
  /** Leave the preview and go back to the live document. */
  onClose: () => void;
}

export function VersionViewer({
  documentId,
  role,
  versionId,
  versions,
  onClose,
}: VersionViewerProps) {
  const detail = useVersionDetail(documentId, versionId);
  const restore = useRestoreVersion(documentId);
  const [confirming, setConfirming] = useState(false);

  const find = (id: string) => versions.find((version) => version.id === id);
  const label = detail.data ? describeVersion(detail.data.version, find) : undefined;

  function confirmRestore() {
    restore.mutate(versionId, {
      onSuccess: () => {
        setConfirming(false);
        onClose(); // the live document, already showing the restored content, takes over
      },
    });
  }

  return (
    <div>
      <div
        role="status"
        className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-rule bg-white px-4 py-3"
      >
        <p className="text-sm">
          {label ? (
            <>
              Viewing an older version: <strong>{label.title}</strong>
              <span className="text-ink-soft"> · {label.subtitle}</span>
            </>
          ) : (
            'Loading version…'
          )}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Back to current
          </Button>
          {can(role, 'restoreVersion') && (
            <Button type="button" disabled={!detail.data} onClick={() => setConfirming(true)}>
              Restore this version
            </Button>
          )}
        </div>
      </div>

      {detail.isError && (
        <FormError>
          {detail.error instanceof ApiRequestError
            ? detail.error.message
            : 'Could not load this version.'}
        </FormError>
      )}
      {detail.data && <VersionPreview snapshot={detail.data.snapshot} />}

      <ConfirmDialog
        open={confirming}
        title="Restore this version?"
        description="Everyone editing right now will see the document change. What is on the page now is saved as a version first, so you can undo this."
        confirmLabel="Restore"
        pending={restore.isPending}
        pendingLabel="Restoring…"
        error={
          restore.isError
            ? restore.error instanceof ApiRequestError
              ? restore.error.message
              : 'Could not restore this version.'
            : undefined
        }
        onConfirm={confirmRestore}
        onCancel={() => {
          setConfirming(false);
          restore.reset();
        }}
      />
    </div>
  );
}
