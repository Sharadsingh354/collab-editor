/**
 * When to take an automatic snapshot. Versions are never made per keystroke: a snapshot is due
 * when the document has changed and either enough time has passed since the last one, or enough
 * changes have piled up. Leaving the document (the last person disconnecting) also takes one.
 */

export interface VersionTiming {
  lastVersionAt: Date;
  now: Date;
  intervalMs: number;
}

/** How long to wait before the next time-based snapshot is due (0 if it is already due). */
export function versionDelayMs({ lastVersionAt, now, intervalMs }: VersionTiming): number {
  return Math.max(0, lastVersionAt.getTime() + intervalMs - now.getTime());
}

export function thresholdReached(updatesSinceVersion: number, threshold: number): boolean {
  return updatesSinceVersion >= threshold;
}
