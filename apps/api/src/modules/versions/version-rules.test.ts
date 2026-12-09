import { describe, expect, it } from 'vitest';
import { thresholdReached, versionDelayMs } from './version-rules';

const at = (iso: string) => new Date(iso);

describe('versionDelayMs', () => {
  const lastVersionAt = at('2026-03-01T09:00:00Z');

  it('waits out the remainder of the interval', () => {
    const now = at('2026-03-01T09:04:00Z');
    expect(versionDelayMs({ lastVersionAt, now, intervalMs: 10 * 60_000 })).toBe(6 * 60_000);
  });

  it('is zero once the interval has passed', () => {
    const now = at('2026-03-01T09:10:00Z');
    expect(versionDelayMs({ lastVersionAt, now, intervalMs: 10 * 60_000 })).toBe(0);
    expect(
      versionDelayMs({ lastVersionAt, now: at('2026-03-01T11:00:00Z'), intervalMs: 600_000 }),
    ).toBe(0);
  });

  it('is the full interval right after a version', () => {
    expect(versionDelayMs({ lastVersionAt, now: lastVersionAt, intervalMs: 600_000 })).toBe(
      600_000,
    );
  });
});

describe('thresholdReached', () => {
  it('triggers at the threshold, not before', () => {
    expect(thresholdReached(99, 100)).toBe(false);
    expect(thresholdReached(100, 100)).toBe(true);
    expect(thresholdReached(250, 100)).toBe(true);
    expect(thresholdReached(0, 100)).toBe(false);
  });
});
