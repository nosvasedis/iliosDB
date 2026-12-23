/** The pages visited last, newest first, remembered per app (admin, seller, store). */
const MAX_REMEMBERED = 24;

export function readRecentPages<P extends string>(storageKey: string, known: ReadonlySet<P>): P[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(stored) ? stored.filter((page): page is P => known.has(page as P)) : [];
  } catch {
    return [];
  }
}

export function withVisit<P extends string>(recent: readonly P[], page: P): P[] {
  return [page, ...recent.filter((other) => other !== page)].slice(0, MAX_REMEMBERED);
}

export function writeRecentPages(storageKey: string, recent: readonly string[]): void {
  try { window.localStorage.setItem(storageKey, JSON.stringify(recent)); } catch { /* storage unavailable */ }
}

/** Where a click on an area leads: the page last used there, otherwise its first page. */
export function areaLandingPage<P extends string>(pages: readonly P[], recent: readonly P[]): P {
  return recent.find((page) => pages.includes(page)) ?? pages[0];
}
