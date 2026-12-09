import type { RefreshTokenRow } from '@/db/schema';

export type RefreshVerdict = 'ok' | 'unknown' | 'reused' | 'expired';

/** Decides what a presented refresh token is. Pure, so every branch is unit-testable. */
export function judgeRefreshToken(
  row: Pick<RefreshTokenRow, 'revokedAt' | 'expiresAt'> | undefined,
  now: Date,
): RefreshVerdict {
  if (!row) return 'unknown';
  if (row.revokedAt) return 'reused';
  if (row.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'ok';
}
