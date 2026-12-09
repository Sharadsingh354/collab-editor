import type { IMAGE_MIME_TYPES } from '@collab/shared';

export type ImageMime = (typeof IMAGE_MIME_TYPES)[number];

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const GIF87 = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61];
const GIF89 = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];
const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];

/**
 * Identifies an image from its leading bytes. The Content-Type a browser sends is just a claim,
 * so this is what decides whether an upload is really a PNG, JPEG, GIF or WebP.
 */
export function detectImageType(bytes: Uint8Array): ImageMime | undefined {
  const at = (signature: number[], offset = 0) =>
    signature.every((byte, index) => bytes[offset + index] === byte);

  if (at(PNG)) return 'image/png';
  if (at(JPEG)) return 'image/jpeg';
  if (at(GIF87) || at(GIF89)) return 'image/gif';
  if (at(RIFF) && at(WEBP, 8)) return 'image/webp';
  return undefined;
}
