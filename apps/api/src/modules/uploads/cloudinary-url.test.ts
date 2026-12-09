import { describe, expect, it } from 'vitest';
import { parseCloudinaryUrl } from './cloudinary-url';

describe('parseCloudinaryUrl', () => {
  it('extracts the three parts', () => {
    expect(parseCloudinaryUrl('cloudinary://123456:s3cr3t-Key@demo-cloud')).toEqual({
      cloudName: 'demo-cloud',
      apiKey: '123456',
      apiSecret: 's3cr3t-Key',
    });
  });

  it('decodes percent-encoded secrets', () => {
    expect(parseCloudinaryUrl('cloudinary://1:p%40ss@c').apiSecret).toBe('p@ss');
  });

  it('rejects other schemes and incomplete URLs', () => {
    expect(() => parseCloudinaryUrl('https://key:secret@cloud')).toThrow('CLOUDINARY_URL');
    expect(() => parseCloudinaryUrl('cloudinary://cloud')).toThrow('CLOUDINARY_URL');
    expect(() => parseCloudinaryUrl('not a url')).toThrow('CLOUDINARY_URL');
  });
});
