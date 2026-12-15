import { useEffect } from 'react';

export const APP_NAME = 'Inhouse DMS';

/** Sets the tab title to "<page> · Inhouse DMS" (or just the app name). */
export function useDocumentTitle(page?: string | null): void {
  useEffect(() => {
    document.title = page ? `${page} · ${APP_NAME}` : APP_NAME;
  }, [page]);
}
