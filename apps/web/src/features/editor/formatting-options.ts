/** Preset choices for the toolbar. Kept free of editor imports so they are easy to test. */

export const DEFAULT_FONT_SIZE = '16px';
export const FONT_SIZES = ['12px', '14px', '16px', '18px', '24px', '32px'] as const;

export const TEXT_COLORS = [
  { name: 'Default', value: '' },
  { name: 'Gray', value: '#566274' },
  { name: 'Red', value: '#a82f1c' },
  { name: 'Orange', value: '#b45309' },
  { name: 'Green', value: '#1b6b46' },
  { name: 'Blue', value: '#2f4bd8' },
  { name: 'Purple', value: '#7e3fb3' },
] as const;

export const HIGHLIGHT_COLORS = [
  { name: 'None', value: '' },
  { name: 'Yellow', value: '#fef08a' },
  { name: 'Green', value: '#bbf7d0' },
  { name: 'Blue', value: '#bfdbfe' },
  { name: 'Pink', value: '#fbcfe8' },
] as const;

const SAFE_FONT_SIZE = /^\d{1,3}(\.\d{1,2})?px$/;

/**
 * Font sizes arrive from three places: the toolbar, pasted HTML, and other collaborators' edits.
 * Only plain pixel values are allowed, so a hostile value can never smuggle other CSS into the
 * style attribute the size is rendered into.
 */
export function sanitizeFontSize(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!SAFE_FONT_SIZE.test(trimmed)) return null;
  const size = Number.parseFloat(trimmed);
  return size >= 8 && size <= 96 ? trimmed : null;
}
