import { useEffect, useRef } from 'react';

/** Open windows, oldest first. Escape closes only the one on top. */
const openWindows: Array<{ close: () => void }> = [];

function handleKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  const top = openWindows[openWindows.length - 1];
  if (!top) return;
  event.preventDefault();
  top.close();
}

export function useEscapeToClose(onClose: () => void, disabled = false): void {
  // Kept in a ref so a re-render of a window underneath does not move it to the top.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (disabled) return undefined;
    const entry = { close: () => onCloseRef.current() };
    if (openWindows.length === 0) document.addEventListener('keydown', handleKeyDown);
    openWindows.push(entry);
    return () => {
      openWindows.splice(openWindows.indexOf(entry), 1);
      if (openWindows.length === 0) document.removeEventListener('keydown', handleKeyDown);
    };
  }, [disabled]);
}
