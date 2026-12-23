import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { formatNumber } from '../../utils/numberFormat';

export interface DockItem {
  id: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: number;
  /** Opens a window instead of a page. */
  opensWindow?: boolean;
  onSelect: () => void;
}

export interface DockAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  /** Ink for creating something, white for looking something up. */
  tone: 'create' | 'find';
}

/** Room a page needs at its end so the floating dock never covers the last row. */
export const DOCK_CLEARANCE = 'calc(4.75rem + max(0.625rem, env(safe-area-inset-bottom, 0px)))';

/** The phone navigation: a light capsule with four stops, and one round button for the most used action. */
export default function PhoneDock({ items, action, floating = true }: { items: DockItem[]; action?: DockAction; floating?: boolean }) {
  const activeIndex = items.findIndex((item) => item.active);
  return (
    <div
      data-nav-dock
      className={`pointer-events-none z-40 px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] print:hidden ${floating ? 'absolute inset-x-0 bottom-0' : 'relative shrink-0'}`}
    >
      {/* The page fades out behind the dock instead of showing through around it. */}
      <div aria-hidden className={`absolute inset-x-0 bg-linear-to-t from-slate-50 to-transparent ${floating ? '-top-2 bottom-0 from-55%' : '-top-3 h-3'}`} />
      <div className="relative mx-auto flex max-w-md items-center gap-1.5">
        <nav
          aria-label="Κύρια πλοήγηση"
          className="pointer-events-auto relative flex h-15 min-w-0 flex-1 rounded-full border border-slate-200 bg-white p-1 shadow-[0_6px_20px_-6px_rgb(6_11_0/0.22)]"
        >
          {activeIndex >= 0 ? (
            <span
              aria-hidden
              className="absolute inset-y-1 left-1 rounded-full bg-slate-100 transition-transform duration-300 ease-[cubic-bezier(0.3,0.9,0.3,1)] motion-reduce:transition-none"
              style={{ width: `calc((100% - 0.5rem) / ${items.length})`, transform: `translateX(${activeIndex * 100}%)` }}
            />
          ) : null}
          {items.map(({ id, label, icon: Icon, active, badge, opensWindow, onSelect }) => (
            <button
              key={id}
              type="button"
              aria-current={active && !opensWindow ? 'page' : undefined}
              aria-haspopup={opensWindow ? 'dialog' : undefined}
              onClick={onSelect}
              className={`relative flex min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-1 rounded-full outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500 ${active ? 'text-slate-900' : 'text-slate-500 active:text-slate-900'}`}
            >
              <span className="relative">
                <Icon size={21} strokeWidth={active ? 2.1 : 1.7} className={active ? 'text-laurel-600' : undefined} aria-hidden />
                {badge ? (
                  <span className="absolute -right-3 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-300 px-1 text-[10px] font-semibold leading-none tabular-nums text-ink">
                    {badge > 99 ? '99+' : formatNumber(badge)}
                  </span>
                ) : null}
              </span>
              <span className={`whitespace-nowrap text-[11px] leading-none tracking-tight max-[374px]:text-[10px] ${active ? 'font-semibold' : 'font-medium'}`}>{label}</span>
            </button>
          ))}
        </nav>
        {action ? (
          <button
            type="button"
            aria-label={action.label}
            onClick={action.onSelect}
            className={`pointer-events-auto grid h-14 w-14 shrink-0 place-items-center rounded-full shadow-[0_6px_20px_-6px_rgb(6_11_0/0.22)] outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-laurel-500 ${
              action.tone === 'create' ? 'bg-laurel-600 text-white active:bg-laurel-700' : 'border border-slate-200 bg-white text-slate-900 active:bg-slate-100'
            }`}
          >
            <action.icon size={22} strokeWidth={2.1} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}
