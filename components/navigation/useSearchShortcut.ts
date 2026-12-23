import { useEffect, useRef } from 'react';

/** Ctrl+K (or ⌘K). By key position, so it works with the Greek keyboard on. */
export function useSearchShortcut(onOpen: () => void, enabled = true): void {
  const handler = useRef(onOpen);
  handler.current = onOpen;
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'KeyK' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      // An open window may hold unsaved text: leaving it stays a decision of its own.
      if (document.querySelector('[aria-modal="true"]')) return;
      handler.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
