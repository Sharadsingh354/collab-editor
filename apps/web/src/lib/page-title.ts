const APP_NAME = 'Collab Editor';

/** "Quarterly plan · Collab Editor": what shows in the tab and what screen readers announce. */
export function formatPageTitle(title?: string | null): string {
  const trimmed = title?.trim();
  return trimmed ? `${trimmed} · ${APP_NAME}` : APP_NAME;
}
