import { describe, expect, it } from 'vitest';
import { IMAGE_MAX_BYTES } from './constants';
import { validateImageFile } from './uploads';

describe('validateImageFile', () => {
  it('accepts the four supported types within the size limit', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif']) {
      expect(validateImageFile({ type, size: 1024 })).toBe(null);
    }
    expect(validateImageFile({ type: 'image/png', size: IMAGE_MAX_BYTES })).toBe(null);
  });

  it('rejects other types, including SVG', () => {
    expect(validateImageFile({ type: 'image/svg+xml', size: 10 })).toBe(
      'Use a PNG, JPEG, WebP or GIF image.',
    );
    expect(validateImageFile({ type: 'application/pdf', size: 10 })).toBe(
      'Use a PNG, JPEG, WebP or GIF image.',
    );
    expect(validateImageFile({ type: '', size: 10 })).toBe('Use a PNG, JPEG, WebP or GIF image.');
  });

  it('rejects empty and oversized files', () => {
    expect(validateImageFile({ type: 'image/png', size: 0 })).toBe('That file is empty.');
    expect(validateImageFile({ type: 'image/png', size: IMAGE_MAX_BYTES + 1 })).toBe(
      'Images can be up to 5 MB.',
    );
  });
});
