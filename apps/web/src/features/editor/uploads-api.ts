import { uploadResponseSchema } from '@collab/shared';
import { apiRequest } from '@/lib/api-client';

export const uploadsApi = {
  /** Uploads an image and returns its public URL. */
  async image(file: File): Promise<string> {
    const form = new FormData();
    form.append('file', file);
    const { url } = await apiRequest('/api/uploads/image', {
      method: 'POST',
      body: form,
      parser: uploadResponseSchema,
    });
    return url;
  },
};
