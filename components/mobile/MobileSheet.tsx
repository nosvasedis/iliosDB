import React, { useEffect, useId, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { DialogFooter, DialogHeader, OVERLAY, SHEET } from '../ui/kit';

/** Part of the page hidden above and below the visible area while the on-screen keyboard is open. */
function useKeyboardInsets() {
  const [insets, setInsets] = useState({ top: 0, bottom: 0 });
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const update = () => {
      const hidden = window.innerHeight - viewport.height;
      // Small differences are browser bars, and zooming in is not a keyboard.
      const open = hidden > 120 && viewport.scale < 1.05;
      const top = open ? Math.max(0, Math.round(viewport.offsetTop)) : 0;
      const bottom = open ? Math.max(0, Math.round(hidden - viewport.offsetTop)) : 0;
      setInsets(prev => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return insets;
}

interface Props {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  /** Buttons next to the close button. */
  actions?: React.ReactNode;
  /** Also runs for Escape and a tap outside: ask here before dropping unsaved input. */
  onClose: () => void;
  /** While saving. */
  closeDisabled?: boolean;
  /** Fixed rows under the title, e.g. tabs. */
  toolbar?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  /** Always full height, so that changing tab does not move the sheet. */
  tall?: boolean;
  bodyClassName?: string;
  /** Stacking class; raise it only for a sheet opened from another sheet. */
  layer?: string;
}

/** The phone window: a sheet from the bottom edge that stays above the keyboard and the navigation bar. */
export default function MobileSheet({
  title, description, icon, actions, onClose, closeDisabled = false, toolbar, footer, children,
  tall = false, bodyClassName = 'p-5', layer = 'z-100',
}: Props) {
  const titleId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const { top, bottom } = useKeyboardInsets();
  useEscapeToClose(onClose, closeDisabled);

  // The sheet just got shorter: keep the field being typed in visible.
  useEffect(() => {
    const field = document.activeElement;
    if (bottom && field && bodyRef.current?.contains(field)) field.scrollIntoView?.({ block: 'nearest' });
  }, [bottom]);

  return (
    <div
      className={`fixed inset-0 flex flex-col justify-end ${layer} ${OVERLAY}`}
      style={{ paddingTop: top, paddingBottom: bottom }}
      onClick={event => { if (event.target === event.currentTarget && !closeDisabled) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`${SHEET} mx-auto w-full max-w-2xl ${tall ? 'h-[92dvh]' : ''}`}
      >
        {/* Direct children only: the kit's buttons are 40px, a thumb needs 44. */}
        <div className="shrink-0 [&>div>button]:h-11 [&>div>button]:w-11">
          <DialogHeader titleId={titleId} title={title} description={description} icon={icon} actions={actions} onClose={onClose} closeDisabled={closeDisabled} />
        </div>
        {toolbar}
        <div ref={bodyRef} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${footer ? '' : 'pb-[max(1.25rem,env(safe-area-inset-bottom))]!'} ${bodyClassName}`}>
          {children}
        </div>
        {footer ? <DialogFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</DialogFooter> : null}
      </div>
    </div>
  );
}
