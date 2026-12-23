import { formatNumber } from '../../utils/numberFormat';

import React, { useEffect, useRef, useState } from 'react';
import { WifiOff, RefreshCw, CloudOff } from 'lucide-react';
import type { MobileAdminPage } from '../../surfaces/pageIds';
import PhoneDock, { DOCK_CLEARANCE, type DockAction, type DockItem } from '../navigation/PhoneDock';

interface MobileLayoutProps {
  children?: React.ReactNode;
  activePage: MobileAdminPage;
  dockItems: DockItem[];
  dockAction?: DockAction;
  isOnline?: boolean;
  isSyncing?: boolean;
  pendingCount?: number;
}

/** Visible part of the page while the on-screen keyboard is open, otherwise null. */
function useKeyboardViewport() {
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

export default function MobileLayout({ children, activePage, dockItems, dockAction, isOnline = true, isSyncing = false, pendingCount = 0 }: MobileLayoutProps) {
  const mainRef = useRef<HTMLElement>(null);
  const keyboard = useKeyboardViewport();
  const keyboardHeight = keyboard?.height;

  // The page just got shorter: keep the field being typed in visible.
  useEffect(() => {
    const field = document.activeElement;
    if (keyboardHeight && field && mainRef.current?.contains(field)) field.scrollIntoView?.({ block: 'nearest' });
  }, [keyboardHeight]);

  // The order builder has its own bar at the bottom and a way back at the top.
  const showDock = !keyboard && activePage !== 'order-builder';
  const showStatus = !isOnline || isSyncing || pendingCount > 0;

  return (
    <div style={keyboard ?? undefined} className="relative flex h-screen flex-col overflow-hidden bg-slate-50 text-ink supports-[height:100dvh]:h-dvh">
      {showStatus && (
        <div
          role="status"
          className={`relative z-50 flex w-full shrink-0 items-center justify-center gap-2 px-4 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top,0px))] text-xs font-semibold text-white transition-colors ${
            !isOnline ? 'bg-red-700' : isSyncing ? 'bg-sky-700' : 'bg-amber-700'
          }`}
        >
          {!isOnline ? (
            <><WifiOff size={14} aria-hidden /> Χωρίς σύνδεση – τοπική αποθήκευση</>
          ) : isSyncing ? (
            <><RefreshCw size={14} className="animate-spin" aria-hidden /> Συγχρονισμός δεδομένων...</>
          ) : (
            <><CloudOff size={14} aria-hidden /> {formatNumber(pendingCount)} εκκρεμείς αλλαγές</>
          )}
        </div>
      )}

      {/* The dock floats over the page: the padding lets the last row, and every sticky bar, stop above it. */}
      <main ref={mainRef} style={showDock ? { paddingBottom: DOCK_CLEARANCE } : undefined} className="min-h-0 flex-1 overflow-y-auto overscroll-none scroll-smooth">
        {children}
      </main>

      {showDock ? <PhoneDock items={dockItems} action={dockAction} /> : null}
    </div>
  );
}
