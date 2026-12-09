import { useSyncExternalStore } from 'react';
import type { CollabProvider } from './collab-provider';
import { describeSync } from './collab-status';

const TONE_STYLES = {
  ok: 'text-ok',
  busy: 'text-ink-soft',
  warn: 'text-[#b45309]',
  error: 'text-down',
} as const;

export function SyncIndicator({ provider }: { provider: CollabProvider }) {
  const snapshot = useSyncExternalStore(provider.subscribe, provider.getSnapshot);
  const { label, tone } = describeSync(snapshot);

  return (
    <p
      role="status"
      aria-live="polite"
      className={`flex items-center gap-2 text-sm ${TONE_STYLES[tone]}`}
    >
      <span aria-hidden="true" className="inline-block size-2 rounded-full bg-current" />
      {label}
    </p>
  );
}
