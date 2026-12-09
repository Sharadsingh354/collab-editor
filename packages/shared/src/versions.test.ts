import { describe, expect, it } from 'vitest';
import { VERSION_REASONS, versionDetailResponseSchema, versionSummarySchema } from './versions';

const id = '3f2b6c1e-8d0a-4c53-9a47-0d6f5b7c1a22';
const summary = {
  id,
  createdAt: '2026-03-01T09:00:00.000Z',
  reason: 'auto',
  author: { id, displayName: 'Ada' },
  restoredFromId: null,
};

describe('version schemas', () => {
  it('accepts every reason and an unknown author', () => {
    for (const reason of VERSION_REASONS) {
      expect(versionSummarySchema.safeParse({ ...summary, reason, author: null }).success).toBe(
        true,
      );
    }
  });

  it('rejects an unknown reason', () => {
    expect(versionSummarySchema.safeParse({ ...summary, reason: 'manual' }).success).toBe(false);
  });

  it('carries the snapshot beside the summary', () => {
    expect(
      versionDetailResponseSchema.safeParse({ version: summary, snapshot: 'AAEC' }).success,
    ).toBe(true);
    expect(versionDetailResponseSchema.safeParse({ version: summary }).success).toBe(false);
  });
});
