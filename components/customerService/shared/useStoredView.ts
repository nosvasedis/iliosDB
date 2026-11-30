import { useCallback, useState } from 'react';

/** Θυμάται την προβολή που προτιμά ο χρήστης σε αυτή τη συσκευή. */
export function useStoredView<T extends string>(key: string, allowed: readonly T[]): [T, (view: T) => void] {
  const [view, setView] = useState<T>(() => {
    try {
      const stored = window.localStorage.getItem(key) as T | null;
      return stored && allowed.includes(stored) ? stored : allowed[0];
    } catch {
      return allowed[0];
    }
  });
  const update = useCallback((next: T) => {
    setView(next);
    try { window.localStorage.setItem(key, next); } catch { /* Μόνο διευκόλυνση. */ }
  }, [key]);
  return [view, update];
}
