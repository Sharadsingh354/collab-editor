/**
 * Arrow-key movement along a toolbar (the WAI-ARIA toolbar pattern): the whole toolbar is a single
 * Tab stop, and the arrow keys, Home and End move between its buttons. Returns the index to focus,
 * or null if the key is not one the toolbar handles.
 */
export function nextToolbarIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;

  switch (key) {
    case 'ArrowRight':
      return current < 0 ? 0 : (current + 1) % count;
    case 'ArrowLeft':
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
