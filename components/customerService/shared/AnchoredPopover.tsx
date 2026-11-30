import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import ViewportPortal from '../ViewportPortal';

/** Πάνω από όλα τα παράθυρα της εξυπηρέτησης (z-190 έως z-260). */
const POPOVER_Z_INDEX = 400;
const GAP = 6;

/**
 * Αναδυόμενο πάνελ κολλημένο σε ένα πεδίο. Αποδίδεται σε portal, ώστε να μην
 * κόβεται μέσα σε παράθυρα που κυλάνε, και ανοίγει προς τα πάνω όταν κάτω δεν χωράει.
 */
export default function AnchoredPopover({
  anchorRef,
  open,
  children,
  minWidth = 360,
  maxHeight = 420,
  popoverRef,
  id,
  role = 'listbox',
}: {
  anchorRef: React.RefObject<HTMLElement | null>;
  open: boolean;
  children: React.ReactNode;
  minWidth?: number;
  maxHeight?: number;
  popoverRef?: React.RefObject<HTMLDivElement | null>;
  id?: string;
  role?: string;
}) {
  const [style, setStyle] = useState<React.CSSProperties | null>(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(Math.max(rect.width, minWidth), viewportWidth - 16);
    const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
    const below = viewportHeight - rect.bottom - GAP - 8;
    const above = rect.top - GAP - 8;
    const openUp = below < Math.min(maxHeight, 260) && above > below;
    const next: React.CSSProperties = {
      position: 'fixed',
      left,
      width,
      maxHeight: Math.max(160, Math.min(maxHeight, openUp ? above : below)),
      zIndex: POPOVER_Z_INDEX,
      ...(openUp ? { bottom: viewportHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
    };
    setStyle((current) => (current && JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, [anchorRef, maxHeight, minWidth]);

  // Μετά από κάθε απόδοση: το πεδίο μπορεί να άλλαξε ύψος (π.χ. νέα ετικέτα φίλτρου).
  // Όχι useLayoutEffect, γιατί στην πρώτη απόδοση το ref του γονέα δεν έχει δεθεί ακόμη.
  useEffect(() => {
    if (open) place();
    else setStyle(null);
  });

  useEffect(() => {
    if (!open) return undefined;
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  if (!open || !style) return null;
  return (
    <ViewportPortal>
      <div
        ref={popoverRef}
        id={id}
        role={role}
        style={style}
        // Το πεδίο κρατά την εστίαση όσο ο χρήστης διαλέγει με το ποντίκι.
        onMouseDown={(event) => event.preventDefault()}
        className="flex flex-col overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl ring-1 ring-slate-900/5 print:hidden"
      >
        {children}
      </div>
    </ViewportPortal>
  );
}

/** Κρατά ορατή την επιλογή όταν ο χρήστης κινείται με τα βελάκια. */
export function useScrollIntoView(popoverRef: React.RefObject<HTMLDivElement | null>, activeIndex: number, open: boolean): void {
  useLayoutEffect(() => {
    if (!open) return;
    const node = popoverRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, open, popoverRef]);
}
