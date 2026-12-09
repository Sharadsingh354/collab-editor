import { describe, expect, it } from 'vitest';
import { detectImageType } from './image-types';

const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));

describe('detectImageType', () => {
  it('recognises each supported format from its signature', () => {
    expect(detectImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(
      'image/png',
    );
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(detectImageType(bytes(...ascii('GIF89a'), 1, 0))).toBe('image/gif');
    expect(detectImageType(bytes(...ascii('GIF87a'), 1, 0))).toBe('image/gif');
    expect(detectImageType(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), 0))).toBe(
      'image/webp',
    );
  });

  it('rejects files that only claim to be images', () => {
    expect(detectImageType(bytes(...ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')))).toBe(
      undefined,
    );
    expect(detectImageType(bytes(...ascii('<?php echo 1; ?>')))).toBe(undefined);
    expect(detectImageType(bytes(...ascii('%PDF-1.7')))).toBe(undefined);
  });

  it('rejects a RIFF container that is not WebP, and empty input', () => {
    expect(detectImageType(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WAVE')))).toBe(undefined);
    expect(detectImageType(new Uint8Array())).toBe(undefined);
  });
});
