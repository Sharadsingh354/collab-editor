import { describe, expect, it } from 'vitest';
import { nextToolbarIndex } from './toolbar-navigation';

describe('nextToolbarIndex', () => {
  it('moves right and left, wrapping at the ends', () => {
    expect(nextToolbarIndex('ArrowRight', 0, 4)).toBe(1);
    expect(nextToolbarIndex('ArrowRight', 3, 4)).toBe(0);
    expect(nextToolbarIndex('ArrowLeft', 2, 4)).toBe(1);
    expect(nextToolbarIndex('ArrowLeft', 0, 4)).toBe(3);
  });

  it('jumps to the first and last item', () => {
    expect(nextToolbarIndex('Home', 2, 4)).toBe(0);
    expect(nextToolbarIndex('End', 1, 4)).toBe(3);
  });

  it('starts from the right end when nothing is focused yet', () => {
    expect(nextToolbarIndex('ArrowRight', -1, 4)).toBe(0);
    expect(nextToolbarIndex('ArrowLeft', -1, 4)).toBe(3);
  });

  it('ignores other keys and an empty toolbar', () => {
    expect(nextToolbarIndex('a', 1, 4)).toBeNull();
    expect(nextToolbarIndex('ArrowUp', 1, 4)).toBeNull();
    expect(nextToolbarIndex('Tab', 1, 4)).toBeNull();
    expect(nextToolbarIndex('ArrowRight', 0, 0)).toBeNull();
  });

  it('stays put on a single-item toolbar', () => {
    expect(nextToolbarIndex('ArrowRight', 0, 1)).toBe(0);
    expect(nextToolbarIndex('ArrowLeft', 0, 1)).toBe(0);
  });
});
