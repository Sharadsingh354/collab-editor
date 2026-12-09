const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5 minutes ago", "yesterday", then a plain date once it is more than a week old. */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  // A timestamp slightly ahead of this device's clock should read as "just now", not "in 2 minutes".
  const seconds = Math.min(0, Math.round((then.getTime() - now.getTime()) / 1000));
  const elapsed = Math.abs(seconds);

  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return relativeFormat.format(Math.round(seconds / MINUTE), 'minute');
  if (elapsed < DAY) return relativeFormat.format(Math.round(seconds / HOUR), 'hour');
  if (elapsed < 7 * DAY) return relativeFormat.format(Math.round(seconds / DAY), 'day');
  return then.toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });
}
