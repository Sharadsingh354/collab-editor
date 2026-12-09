import { describe, expect, it } from 'vitest';
import { formatPageTitle } from './page-title';

describe('formatPageTitle', () => {
  it('puts the page first and the app name last', () => {
    expect(formatPageTitle('Documents')).toBe('Documents · Collab Editor');
  });

  it('falls back to the app name for empty or missing titles', () => {
    expect(formatPageTitle()).toBe('Collab Editor');
    expect(formatPageTitle(null)).toBe('Collab Editor');
    expect(formatPageTitle('   ')).toBe('Collab Editor');
  });

  it('trims the title', () => {
    expect(formatPageTitle('  Plan ')).toBe('Plan · Collab Editor');
  });
});
