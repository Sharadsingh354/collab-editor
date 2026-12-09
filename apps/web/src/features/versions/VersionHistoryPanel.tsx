import { Button, FormError } from '@/components/ui';
import { ApiRequestError } from '@/lib/api-client';
import { useVersions } from './use-versions';
import { describeVersion } from './version-labels';

interface VersionHistoryPanelProps {
  documentId: string;
  selectedId: string | null;
  onSelect: (versionId: string | null) => void;
  onClose: () => void;
}

export function VersionHistoryPanel({
  documentId,
  selectedId,
  onSelect,
  onClose,
}: VersionHistoryPanelProps) {
  const versions = useVersions(documentId, true);
  const list = versions.data ?? [];
  const find = (id: string) => list.find((version) => version.id === id);

  return (
    <aside aria-label="Version history" className="rounded-lg border border-rule bg-white">
      <div className="flex items-center justify-between border-b border-rule px-4 py-3">
        <h2 className="font-display text-lg">Version history</h2>
        <Button type="button" variant="secondary" className="px-3 py-1 text-sm" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="max-h-[32rem] overflow-y-auto">
        {versions.isPending && <p className="px-4 py-3 text-sm text-ink-soft">Loading…</p>}
        {versions.isError && (
          <div className="p-4">
            <FormError>
              {versions.error instanceof ApiRequestError
                ? versions.error.message
                : 'Could not load the history.'}
            </FormError>
          </div>
        )}
        {versions.isSuccess && list.length === 0 && (
          <p className="px-4 py-4 text-sm text-ink-soft">
            No versions yet. One is saved every so often while people edit, and when the last person
            leaves the document.
          </p>
        )}

        <ul className="divide-y divide-rule">
          {list.map((version) => {
            const { title, subtitle } = describeVersion(version, find);
            const selected = version.id === selectedId;
            return (
              <li key={version.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(selected ? null : version.id)}
                  className={`block w-full px-4 py-3 text-left hover:bg-paper ${
                    selected ? 'bg-paper ring-1 ring-inset ring-ink' : ''
                  }`}
                >
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-sm text-ink-soft">{subtitle}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}
