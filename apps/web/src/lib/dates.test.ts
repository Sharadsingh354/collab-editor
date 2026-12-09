import { describe, expect, it } from 'vitest';
import { formatRelative } from './dates';

const now = new Date('2026-03-10T12:00:00Z');
const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();

describe('formatRelative', () => {
  it('says "just now" for the last minute and for slightly-future timestamps', () => {
    expect(formatRelative(ago(5), now)).toBe('just now');
    expect(formatRelative(ago(-30), now)).toBe('just now');
  });

  it('uses minutes, hours and days', () => {
    expect(formatRelative(ago(5 * 60), now)).toBe('5 minutes ago');
    expect(formatRelative(ago(3600), now)).toBe('1 hour ago');
    expect(formatRelative(ago(3 * 3600), now)).toBe('3 hours ago');
    expect(formatRelative(ago(86400), now)).toBe('yesterday');
    expect(formatRelative(ago(3 * 86400), now)).toBe('3 days ago');
  });

  it('falls back to a calendar date after a week', () => {
    expect(formatRelative('2026-01-02T12:00:00Z', now)).toBe('Jan 2, 2026');
  });
});
