import { useEffect, useMemo, useState } from 'react';
import { readRecentPages, withVisit, writeRecentPages } from './recentPages';

/** Records the page on screen. The first entry is always the current page. */
export function useRecentPages<P extends string>(storageKey: string, activePage: P, pages: readonly P[]): P[] {
  const known = useMemo(() => new Set(pages), [pages]);
  const [recent, setRecent] = useState<P[]>(() => readRecentPages(storageKey, known));
  useEffect(() => {
    if (!known.has(activePage)) return;
    setRecent((previous) => {
      if (previous[0] === activePage) return previous;
      const next = withVisit(previous, activePage);
      writeRecentPages(storageKey, next);
      return next;
    });
  }, [activePage, known, storageKey]);
  return recent;
}
