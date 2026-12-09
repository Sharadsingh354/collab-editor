import { describe, expect, it } from 'vitest';
import { normalizeImageUrl, normalizeLinkUrl } from './urls';

describe('normalizeLinkUrl', () => {
  it('keeps http, https and mailto links as typed', () => {
    expect(normalizeLinkUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(normalizeLinkUrl('http://example.com')).toBe('http://example.com');
    expect(normalizeLinkUrl('mailto:ada@example.com')).toBe('mailto:ada@example.com');
    expect(normalizeLinkUrl('  https://example.com  ')).toBe('https://example.com');
  });

  it('assumes https for bare domains and mailto for bare emails', () => {
    expect(normalizeLinkUrl('example.com')).toBe('https://example.com');
    expect(normalizeLinkUrl('example.com/docs')).toBe('https://example.com/docs');
    expect(normalizeLinkUrl('ada@example.com')).toBe('mailto:ada@example.com');
  });

  it('rejects script-capable and unsupported schemes in any case', () => {
    expect(normalizeLinkUrl('javascript:alert(1)')).toBe(null);
    expect(normalizeLinkUrl('JaVaScRiPt:alert(1)')).toBe(null);
    expect(normalizeLinkUrl('data:text/html,<script>alert(1)</script>')).toBe(null);
    expect(normalizeLinkUrl('vbscript:msgbox(1)')).toBe(null);
    expect(normalizeLinkUrl('ftp://files.example.com')).toBe(null);
    expect(normalizeLinkUrl('file:///etc/passwd')).toBe(null);
  });

  it('rejects empty input, spaces and single words', () => {
    expect(normalizeLinkUrl('')).toBe(null);
    expect(normalizeLinkUrl('   ')).toBe(null);
    expect(normalizeLinkUrl('not a url')).toBe(null);
    expect(normalizeLinkUrl('localhost')).toBe(null);
  });
});

describe('normalizeImageUrl', () => {
  it('accepts https links only', () => {
    expect(normalizeImageUrl('https://cdn.example.com/a.png')).toBe(
      'https://cdn.example.com/a.png',
    );
    expect(normalizeImageUrl('http://cdn.example.com/a.png')).toBe(null);
    expect(normalizeImageUrl('data:image/png;base64,AAAA')).toBe(null);
    expect(normalizeImageUrl('javascript:alert(1)')).toBe(null);
    expect(normalizeImageUrl('cdn.example.com/a.png')).toBe(null);
    expect(normalizeImageUrl('https://')).toBe(null);
  });
});
