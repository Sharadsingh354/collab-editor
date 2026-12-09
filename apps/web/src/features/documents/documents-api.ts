import {
  documentListResponseSchema,
  documentResponseSchema,
  ticketResponseSchema,
  type DocumentListResponse,
  type DocumentSummary,
} from '@collab/shared';
import { apiRequest } from '@/lib/api-client';

export const documentsApi = {
  list({
    query,
    cursor,
  }: {
    query: string;
    cursor?: string | undefined;
  }): Promise<DocumentListResponse> {
    const params = new URLSearchParams();
    if (query) params.set('query', query);
    if (cursor) params.set('cursor', cursor);
    const suffix = params.size > 0 ? `?${params.toString()}` : '';
    return apiRequest(`/api/documents${suffix}`, { parser: documentListResponseSchema });
  },

  async get(id: string): Promise<DocumentSummary> {
    const { document } = await apiRequest(`/api/documents/${encodeURIComponent(id)}`, {
      parser: documentResponseSchema,
    });
    return document;
  },

  async create(title?: string): Promise<DocumentSummary> {
    const { document } = await apiRequest('/api/documents', {
      method: 'POST',
      body: title ? { title } : {},
      parser: documentResponseSchema,
    });
    return document;
  },

  async rename(id: string, title: string): Promise<DocumentSummary> {
    const { document } = await apiRequest(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { title },
      parser: documentResponseSchema,
    });
    return document;
  },

  /** A single-use ticket for opening this document's collaboration WebSocket. */
  async ticket(id: string): Promise<string> {
    const { ticket } = await apiRequest(`/api/documents/${encodeURIComponent(id)}/ticket`, {
      method: 'POST',
      parser: ticketResponseSchema,
    });
    return ticket;
  },

  async remove(id: string): Promise<void> {
    await apiRequest(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};
