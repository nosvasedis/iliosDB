import { useEffect, useState } from 'react';

/** Visible part of the page while the on-screen keyboard is open, otherwise null. */
export function useKeyboardViewport() {
  const [visible, setVisible] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const update = () => {
      // Small differences are browser bars, and zooming in is not a keyboard.
      const open = window.innerHeight - viewport.height > 120 && viewport.scale < 1.05;
      const next = open ? { top: Math.max(0, Math.round(viewport.offsetTop)), height: Math.round(viewport.height) } : null;
      setVisible((prev) => (prev?.top === next?.top && prev?.height === next?.height ? prev : next));
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return visible;
}
