/** Nearest-rank percentile of an ascending-sorted list. `p` is 0 to 100. */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))] as number;
}

export interface Summary {
  count: number;
  min: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

export function summarize(samples: readonly number[]): Summary | undefined {
  if (samples.length === 0) return undefined;
  const sorted = [...samples].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  return {
    count: sorted.length,
    min: sorted[0] as number,
    mean: total / sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1] as number,
  };
}

export function formatSummary(label: string, summary: Summary | undefined, unit = 'ms'): string {
  if (!summary) return `${label}: no samples`;
  const f = (n: number) => `${n.toFixed(1)}${unit}`;
  return (
    `${label}: n=${summary.count} min=${f(summary.min)} mean=${f(summary.mean)} ` +
    `p50=${f(summary.p50)} p95=${f(summary.p95)} p99=${f(summary.p99)} max=${f(summary.max)}`
  );
}
