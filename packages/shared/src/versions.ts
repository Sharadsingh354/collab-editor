import { z } from 'zod';

/**
 * Why a version exists:
 * - auto: the periodic snapshot (time interval, change threshold, or last person leaving)
 * - before_restore: the document exactly as it was just before someone restored an older version
 * - restored: the document just after a restore, linked to the version it came from
 */
export const VERSION_REASONS = ['auto', 'before_restore', 'restored'] as const;
export type VersionReason = (typeof VERSION_REASONS)[number];

export const versionSummarySchema = z.object({
  id: z.uuid(),
  createdAt: z.string(),
  reason: z.enum(VERSION_REASONS),
  /** The last person to edit before an automatic snapshot, or whoever restored. Null if unknown. */
  author: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  restoredFromId: z.uuid().nullable(),
});
export type VersionSummary = z.infer<typeof versionSummarySchema>;

export const versionListResponseSchema = z.object({ versions: z.array(versionSummarySchema) });
export type VersionListResponse = z.infer<typeof versionListResponseSchema>;

/** `snapshot` is the version's full Yjs state, base64-encoded, for rendering a preview. */
export const versionDetailResponseSchema = z.object({
  version: versionSummarySchema,
  snapshot: z.string(),
});
export type VersionDetailResponse = z.infer<typeof versionDetailResponseSchema>;

export const restoreResponseSchema = z.object({ version: versionSummarySchema });
export type RestoreResponse = z.infer<typeof restoreResponseSchema>;
