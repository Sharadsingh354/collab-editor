import {
  documentResponseSchema,
  permissionResponseSchema,
  permissionsResponseSchema,
  shareLinkResponseSchema,
  type DocumentSummary,
  type PermissionEntry,
  type PermissionsResponse,
  type ShareLink,
  type ShareableRole,
} from '@collab/shared';
import { apiRequest } from '@/lib/api-client';

const base = (documentId: string) => `/api/documents/${encodeURIComponent(documentId)}`;

export const sharingApi = {
  list(documentId: string): Promise<PermissionsResponse> {
    return apiRequest(`${base(documentId)}/permissions`, { parser: permissionsResponseSchema });
  },

  async share(documentId: string, email: string, role: ShareableRole): Promise<PermissionEntry> {
    const { permission } = await apiRequest(`${base(documentId)}/share`, {
      method: 'POST',
      body: { email, role },
      parser: permissionResponseSchema,
    });
    return permission;
  },

  async changeRole(
    documentId: string,
    userId: string,
    role: ShareableRole,
  ): Promise<PermissionEntry> {
    const { permission } = await apiRequest(
      `${base(documentId)}/permissions/${encodeURIComponent(userId)}`,
      { method: 'PATCH', body: { role }, parser: permissionResponseSchema },
    );
    return permission;
  },

  async remove(documentId: string, userId: string): Promise<void> {
    await apiRequest(`${base(documentId)}/permissions/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
  },

  async setLink(documentId: string, role: ShareableRole): Promise<ShareLink> {
    const { link } = await apiRequest(`${base(documentId)}/link`, {
      method: 'PUT',
      body: { role },
      parser: shareLinkResponseSchema,
    });
    return link;
  },

  async disableLink(documentId: string): Promise<void> {
    await apiRequest(`${base(documentId)}/link`, { method: 'DELETE' });
  },

  async acceptLink(token: string): Promise<DocumentSummary> {
    const { document } = await apiRequest(`/api/links/${encodeURIComponent(token)}/accept`, {
      method: 'POST',
      parser: documentResponseSchema,
    });
    return document;
  },
};
