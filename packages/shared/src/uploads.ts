import { z } from 'zod';
import { IMAGE_MAX_BYTES, IMAGE_MIME_TYPES } from './constants';

export const uploadResponseSchema = z.object({ url: z.url() });
export type UploadResponse = z.infer<typeof uploadResponseSchema>;

/**
 * Checks a file's declared type and size before it is sent. This is a convenience for fast
 * feedback; the server re-checks the actual bytes and never trusts these values.
 * Returns a message for the user, or null when the file is acceptable.
 */
export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!(IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    return 'Use a PNG, JPEG, WebP or GIF image.';
  }
  if (file.size > IMAGE_MAX_BYTES) {
    return `Images can be up to ${IMAGE_MAX_BYTES / (1024 * 1024)} MB.`;
  }
  if (file.size === 0) {
    return 'That file is empty.';
  }
  return null;
}
