import { describe, expect, it } from 'vitest';
import { FONT_SIZES, sanitizeFontSize } from './formatting-options';

describe('sanitizeFontSize', () => {
  it('accepts every preset and plain pixel values in range', () => {
    for (const size of FONT_SIZES) expect(sanitizeFontSize(size)).toBe(size);
    expect(sanitizeFontSize(' 20px ')).toBe('20px');
    expect(sanitizeFontSize('13.5px')).toBe('13.5px');
  });

  it('rejects empty values, other units and out-of-range sizes', () => {
    expect(sanitizeFontSize(null)).toBe(null);
    expect(sanitizeFontSize(undefined)).toBe(null);
    expect(sanitizeFontSize('')).toBe(null);
    expect(sanitizeFontSize('2em')).toBe(null);
    expect(sanitizeFontSize('7px')).toBe(null);
    expect(sanitizeFontSize('97px')).toBe(null);
  });

  it('rejects anything that tries to carry extra CSS', () => {
    expect(sanitizeFontSize('16px; background: url(https://evil.example/x)')).toBe(null);
    expect(sanitizeFontSize('16px}body{display:none')).toBe(null);
    expect(sanitizeFontSize('expression(alert(1))')).toBe(null);
    expect(sanitizeFontSize('calc(1px + 1px)')).toBe(null);
  });
});
