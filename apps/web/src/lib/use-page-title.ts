import { useEffect } from 'react';
import { formatPageTitle } from './page-title';

/** Sets the browser tab title for as long as the page is shown. */
export function usePageTitle(title?: string | null): void {
  useEffect(() => {
    document.title = formatPageTitle(title);
  }, [title]);
}
