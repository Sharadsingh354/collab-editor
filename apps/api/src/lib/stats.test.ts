import { describe, expect, it } from 'vitest';
import { formatSummary, percentile, summarize } from './stats';

describe('percentile', () => {
  const data = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100

  it('uses nearest rank', () => {
    expect(percentile(data, 50)).toBe(50);
    expect(percentile(data, 95)).toBe(95);
    expect(percentile(data, 99)).toBe(99);
    expect(percentile(data, 100)).toBe(100);
  });

  it('handles the extremes and tiny lists', () => {
    expect(percentile(data, 0)).toBe(1);
    expect(percentile([7], 99)).toBe(7);
    expect(Number.isNaN(percentile([], 50))).toBe(true);
  });
});

describe('summarize', () => {
  it('returns nothing for no samples', () => {
    expect(summarize([])).toBeUndefined();
  });

  it('computes the usual figures regardless of input order', () => {
    const summary = summarize([40, 10, 30, 20, 50]);
    expect(summary).toEqual({ count: 5, min: 10, mean: 30, p50: 30, p95: 50, p99: 50, max: 50 });
  });

  it('does not change the input', () => {
    const input = [3, 1, 2];
    summarize(input);
    expect(input).toEqual([3, 1, 2]);
  });
});

describe('formatSummary', () => {
  it('prints one readable line', () => {
    const line = formatSummary('latency', summarize([10, 20, 30]));
    expect(line).toBe(
      'latency: n=3 min=10.0ms mean=20.0ms p50=20.0ms p95=30.0ms p99=30.0ms max=30.0ms',
    );
    expect(formatSummary('latency', undefined)).toBe('latency: no samples');
  });
});
