import {
  restoreResponseSchema,
  versionDetailResponseSchema,
  versionListResponseSchema,
  type VersionDetailResponse,
  type VersionSummary,
} from '@collab/shared';
import { apiRequest } from '@/lib/api-client';

const base = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}/versions`;

export const versionsApi = {
  async list(documentId: string): Promise<VersionSummary[]> {
    const { versions } = await apiRequest(base(documentId), { parser: versionListResponseSchema });
    return versions;
  },

  get(documentId: string, versionId: string): Promise<VersionDetailResponse> {
    return apiRequest(`${base(documentId)}/${encodeURIComponent(versionId)}`, {
      parser: versionDetailResponseSchema,
    });
  },

  async restore(documentId: string, versionId: string): Promise<VersionSummary> {
    const { version } = await apiRequest(
      `${base(documentId)}/${encodeURIComponent(versionId)}/restore`,
      {
        method: 'POST',
        parser: restoreResponseSchema,
      },
    );
    return version;
  },
};
