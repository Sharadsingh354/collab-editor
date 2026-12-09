import { useQuery } from '@tanstack/react-query';
import type { HealthResponse } from '@collab/shared';
import { fetchHealth } from '@/lib/api';

type RowState = 'running' | 'down' | 'unknown' | 'checking';

interface Row {
  name: string;
  state: RowState;
}

const LABELS: Record<RowState, string> = {
  running: 'Running',
  down: 'Not responding',
  unknown: 'Unknown',
  checking: 'Checking…',
};

const STYLES: Record<RowState, string> = {
  running: 'text-ok',
  down: 'text-down',
  unknown: 'text-ink-soft',
  checking: 'text-ink-soft',
};

function toRows(health: HealthResponse | undefined, apiFailed: boolean): Row[] {
  const fromCheck = (state: 'up' | 'down' | undefined): RowState => {
    if (state) return state === 'up' ? 'running' : 'down';
    return apiFailed ? 'unknown' : 'checking';
  };

  return [
    { name: 'API', state: health ? 'running' : apiFailed ? 'down' : 'checking' },
    { name: 'PostgreSQL', state: fromCheck(health?.checks.postgres) },
    { name: 'Redis', state: fromCheck(health?.checks.redis) },
  ];
}

export function StatusPanel() {
  const { data, isError } = useQuery({
    queryKey: ['health'],
    queryFn: () => fetchHealth(),
    refetchInterval: 5_000,
    retry: false,
  });

  const rows = toRows(data, isError);
  const needsAttention = rows.some((row) => row.state === 'down' || row.state === 'unknown');

  return (
    <section aria-labelledby="status-heading" className="mt-12">
      <h2 id="status-heading" className="font-display text-xl">
        Local services
      </h2>
      <ul className="mt-4 divide-y divide-rule border-y border-rule">
        {rows.map((row) => (
          <li key={row.name} className="flex items-center justify-between py-3">
            <span>{row.name}</span>
            <span className={`flex items-center gap-2 text-sm font-medium ${STYLES[row.state]}`}>
              <span aria-hidden="true" className="inline-block size-2 rounded-full bg-current" />
              {LABELS[row.state]}
            </span>
          </li>
        ))}
      </ul>
      {needsAttention && (
        <p className="mt-4 text-sm text-ink-soft" role="status">
          Start the databases with <code>pnpm db:up</code> and the API with{' '}
          <code>pnpm --filter @collab/api dev</code>, or run everything with <code>pnpm dev</code>.
        </p>
      )}
    </section>
  );
}
