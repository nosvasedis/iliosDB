import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LogOut, PanelLeftClose, PanelLeftOpen, Plus, Search, type LucideIcon } from 'lucide-react';
import type { SurfaceNavItem } from '../../surfaces/navConfig';
import { APP_VERSION_LABEL, resolveConnection, type ConnectionInput, type ConnectionKind } from '../../features/navigation/connection';
import { areaLandingPage } from '../../features/navigation/recentPages';
import BrandMark from '../ui/BrandMark';
import { formatNumber } from '../../utils/numberFormat';
import { IconButton } from '../ui/kit';
import { useMediaQuery } from '../shell/viewport';

export interface RailEntry<P extends string> {
  id: string;
  title: string;
  icon: LucideIcon;
  /** One page: the entry is that page. More: the entry opens a panel with them. */
  items: SurfaceNavItem<P>[];
}

export interface NavRailProps<P extends string> {
  entries: RailEntry<P>[];
  activePage: P;
  onNavigate: (page: P) => void;
  /** Newest first; decides where a click on an area leads. */
  recentPages?: readonly P[];
  badges?: Partial<Record<P, number>>;
  onSearch?: () => void;
  primaryAction?: { label: string; shortLabel: string; onClick: () => void; isActive?: boolean };
  settingsItem?: SurfaceNavItem<P>;
  account?: { name: string; workspace: string; onLogout: () => void };
  connection: ConnectionInput;
  /** Lets the pages of the current area stay open beside the rail, remembered under this key. */
  dockStorageKey?: string;
}

const OPEN_DELAY_MS = 70;
/** Longer once a panel is open, so a diagonal move towards it does not switch area on the way. */
const SWITCH_DELAY_MS = 170;
const CLOSE_DELAY_MS = 240;

/** One height for every stop, so the marker of the current one can slide between them. */
const STOP_HEIGHT = 'h-[62px] [@media(max-height:719px)]:h-[54px]';
const FOCUS = 'outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500';

const badgeText = (count: number) => (count > 99 ? '99+' : formatNumber(count));
const sumBadges = <P extends string>(items: SurfaceNavItem<P>[], badges?: Partial<Record<P, number>>) =>
  items.reduce((sum, item) => sum + (badges?.[item.id] ?? 0), 0);

const CONNECTION_DOT: Record<ConnectionKind, string> = {
  online: 'bg-emerald-600',
  local: 'bg-amber-500',
  syncing: 'bg-sky-600',
  pending: 'bg-amber-500',
  offline: 'bg-red-600',
};

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toLocaleUpperCase('el') ?? '').join('') || '•';

type StopProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  icon: LucideIcon;
  text: string;
  active?: boolean;
  /** The marker is drawn by the list behind the stop. */
  slidingMarker?: boolean;
  badge?: number;
};

const Stop = React.forwardRef<HTMLButtonElement, StopProps>(function Stop(
  { icon: Icon, text, active = false, slidingMarker = false, badge = 0, className = '', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={`group relative flex w-full shrink-0 flex-col items-center justify-center gap-1 rounded-2xl ${STOP_HEIGHT} ${FOCUS} ${className}`}
      {...rest}
    >
      <span className={`relative grid h-8 w-13 place-items-center rounded-xl transition-colors duration-200 ${active ? `text-laurel-800 ${slidingMarker ? '' : 'bg-laurel-200'}` : 'text-slate-600 group-hover:bg-slate-200 group-hover:text-slate-900 group-aria-expanded:bg-slate-200 group-aria-expanded:text-slate-900'}`}>
        <Icon size={20} strokeWidth={active ? 2 : 1.75} aria-hidden />
        {badge > 0 ? (
          <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-slate-100 bg-amber-300 px-1 text-[10px] font-semibold leading-none tabular-nums text-ink box-content">
            {badgeText(badge)}
          </span>
        ) : null}
      </span>
      <span className={`max-w-full truncate leading-tight ${text.length > 12 ? 'text-[10.5px] tracking-[-0.045em]' : 'text-[11px] tracking-tight'} ${active ? 'font-semibold text-slate-900' : 'font-medium text-slate-600 group-hover:text-slate-900'}`}>{text}</span>
    </button>
  );
});

function PageRow<P extends string>({ item, active, badge, onClick }: { item: SurfaceNavItem<P>; active: boolean; badge?: number; onClick: () => void }) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      data-nav-page
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors ${FOCUS} ${active ? 'bg-laurel-50 font-semibold text-slate-900' : 'font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900'}`}
    >
      <Icon size={17} strokeWidth={1.9} className={`shrink-0 ${active ? 'text-laurel-600' : 'text-slate-500'}`} aria-hidden />
      <span className="min-w-0 flex-1 py-1.5 leading-snug">{item.label}</span>
      {badge ? <span className="shrink-0 rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-amber-800">{badgeText(badge)}</span> : null}
    </button>
  );
}

const readDocked = (key?: string) => {
  try { return !!key && window.localStorage.getItem(key) === '1'; } catch { return false; }
};

/** Arrow keys walk the pages of a panel; left or Escape goes back to the rail. */
function panelKeys(event: React.KeyboardEvent<HTMLElement>, back: () => void) {
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-nav-page]'));
  const index = rows.indexOf(document.activeElement as HTMLElement);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    rows[(index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus();
  } else if (event.key === 'ArrowLeft' || event.key === 'Escape') {
    event.preventDefault();
    back();
  }
}

/**
 * The navigation of every wide screen: a light rail with one stop per area of the business. An area
 * shows its pages beside it on hover; a click returns to the page last used there.
 */
export default function NavRail<P extends string>({
  entries, activePage, onNavigate, recentPages = [], badges, onSearch, primaryAction, settingsItem, account, connection, dockStorageKey,
}: NavRailProps<P>) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [docked, setDocked] = useState(() => readDocked(dockStorageKey));
  const [panelPos, setPanelPos] = useState({ top: 0, left: 0 });
  const railRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const stopRefs = useRef(new Map<string, HTMLButtonElement>());
  const timer = useRef<number | undefined>(undefined);
  const pointerType = useRef('mouse');
  const focusPanel = useRef(false);

  const activeIndex = primaryAction?.isActive ? -1 : entries.findIndex((entry) => entry.items.some((item) => item.id === activePage));
  const activeEntry = entries[activeIndex];
  const openEntry = entries.find((entry) => entry.id === openId && entry.items.length > 1);
  // On a small screen the work needs the width more than the menu does.
  const isWide = useMediaQuery('(min-width: 1280px)');
  const canDock = !!dockStorageKey && isWide;
  const isDocked = canDock && docked;
  const status = resolveConnection(connection);

  const later = useCallback((action: () => void, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(action, delay);
  }, []);
  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpenId(null);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const toggleDock = () => {
    const next = !docked;
    setDocked(next);
    close();
    try { window.localStorage.setItem(dockStorageKey!, next ? '1' : '0'); } catch { /* storage unavailable */ }
  };

  const go = (page: P) => {
    close();
    onNavigate(page);
  };

  // The floating panel starts level with its stop and always stays inside the window.
  useLayoutEffect(() => {
    if (!openEntry || isDocked) return undefined;
    const place = () => {
      const stop = stopRefs.current.get(openEntry.id)?.getBoundingClientRect();
      const rail = railRef.current?.getBoundingClientRect();
      if (!stop || !rail) return;
      const height = panelRef.current?.offsetHeight ?? 0;
      setPanelPos({ top: Math.max(8, Math.min(stop.top - 6, window.innerHeight - height - 8)), left: rail.right });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [openEntry, isDocked]);

  useEffect(() => {
    if (!openEntry || !focusPanel.current) return;
    focusPanel.current = false;
    const panel = panelRef.current;
    (panel?.querySelector<HTMLElement>('[aria-current="page"]') ?? panel?.querySelector<HTMLElement>('[data-nav-page]'))?.focus();
  }, [openEntry]);

  // Touch has no "leave": a tap anywhere else closes. Escape does too, before any window underneath reacts.
  const anythingOpen = !!openEntry || accountOpen;
  useEffect(() => {
    if (!anythingOpen) return undefined;
    const closeAll = () => { close(); setAccountOpen(false); };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!railRef.current?.contains(target) && !panelRef.current?.contains(target)) closeAll();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeAll();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [anythingOpen, close]);

  const backToStop = () => {
    const id = openId ?? activeEntry?.id;
    close();
    if (id) stopRefs.current.get(id)?.focus();
  };

  const entryProps = (entry: RailEntry<P>): Partial<StopProps> => {
    const isArea = entry.items.length > 1;
    const isActive = entry === activeEntry;
    const landing = areaLandingPage(entry.items.map((item) => item.id), recentPages);
    if (!isArea) {
      return {
        'aria-current': isActive ? 'page' : undefined,
        'aria-label': entry.items[0].label,
        onClick: () => go(entry.items[0].id),
        onPointerEnter: (event) => { if (event.pointerType === 'mouse' && openId) later(close, SWITCH_DELAY_MS); },
      };
    }
    return {
      'aria-haspopup': 'true',
      'aria-expanded': openId === entry.id,
      onPointerDown: (event) => { pointerType.current = event.pointerType; },
      onPointerEnter: (event) => {
        if (event.pointerType !== 'mouse') return;
        setAccountOpen(false);
        later(() => setOpenId(entry.id), openId && openId !== entry.id ? SWITCH_DELAY_MS : OPEN_DELAY_MS);
      },
      onKeyDown: (event) => {
        pointerType.current = 'keyboard';
        if (event.key !== 'ArrowRight') return;
        event.preventDefault();
        focusPanel.current = true;
        setOpenId(entry.id);
      },
      onClick: () => {
        // A finger cannot hover, so its first tap shows the pages.
        if (pointerType.current === 'touch' || pointerType.current === 'pen') {
          setOpenId((current) => (current === entry.id ? null : entry.id));
          return;
        }
        if (!isActive) onNavigate(landing);
        if (pointerType.current === 'mouse') { window.clearTimeout(timer.current); setOpenId(entry.id); }
      },
    };
  };

  const shownEntry = openEntry ?? activeEntry;
  const recentItems = useMemo(() => {
    const all = entries.flatMap((entry) => entry.items);
    return recentPages.filter((page) => page !== activePage).map((page) => all.find((item) => item.id === page)).filter((item): item is SurfaceNavItem<P> => !!item).slice(0, 6);
  }, [entries, recentPages, activePage]);

  const pageRows = (items: SurfaceNavItem<P>[]) => items.map((item) => (
    <PageRow key={item.id} item={item} active={item.id === activePage} badge={badges?.[item.id]} onClick={() => go(item.id)} />
  ));
  const keepOpen = { onPointerEnter: () => window.clearTimeout(timer.current) };

  return (
    <div className="flex h-full shrink-0 print:hidden" onPointerLeave={(event) => { if (event.pointerType === 'mouse') later(() => setOpenId(null), CLOSE_DELAY_MS); }}>
      <aside
        ref={railRef}
        data-nav-rail
        aria-label="Κύρια πλοήγηση"
        className="relative z-40 flex h-full w-[5.5rem] shrink-0 flex-col items-center bg-slate-100 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.25rem,env(safe-area-inset-left))] pt-3"
      >
        <BrandMark size={44} className="mb-2.5 [@media(max-height:619px)]:hidden" />

        {onSearch ? (
          <button
            type="button"
            onClick={() => { close(); onSearch(); }}
            aria-label="Αναζήτηση παντού"
            aria-keyshortcuts="Control+K"
            title="Αναζήτηση παντού (Ctrl+K)"
            className={`mb-2 flex h-12 w-full shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 ${FOCUS}`}
          >
            <Search size={17} aria-hidden />
            <span className="text-[11px] font-medium leading-none tracking-tight">Αναζήτηση</span>
          </button>
        ) : null}
        {primaryAction ? (
          <button
            type="button"
            onClick={() => { close(); primaryAction.onClick(); }}
            aria-label={primaryAction.label}
            title={primaryAction.label}
            aria-current={primaryAction.isActive ? 'page' : undefined}
            className={`mb-2 flex h-12 w-full shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl bg-laurel-600 text-white transition-colors hover:bg-laurel-700 ${FOCUS}`}
          >
            <Plus size={18} strokeWidth={2.5} aria-hidden />
            <span className="text-[11px] font-semibold leading-none text-white">{primaryAction.shortLabel}</span>
          </button>
        ) : null}

        <nav className="no-scrollbar min-h-0 w-full flex-1 overflow-y-auto overscroll-contain" aria-label="Ενότητες">
          <div className="relative">
            {activeIndex >= 0 ? (
              <span
                aria-hidden
                className={`pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center justify-center gap-1 transition-transform duration-300 ease-[cubic-bezier(0.3,0.9,0.3,1)] motion-reduce:transition-none ${STOP_HEIGHT}`}
                style={{ transform: `translateY(${activeIndex * 100}%)` }}
              >
                <span className="h-8 w-13 rounded-xl bg-laurel-200" />
                <span className="text-[11px] leading-tight">&nbsp;</span>
              </span>
            ) : null}
            {entries.map((entry) => (
              <Stop
                key={entry.id}
                ref={(node) => { if (node) stopRefs.current.set(entry.id, node); else stopRefs.current.delete(entry.id); }}
                icon={entry.icon}
                text={entry.title}
                active={entry === activeEntry}
                slidingMarker
                badge={sumBadges(entry.items, badges)}
                {...entryProps(entry)}
              />
            ))}
          </div>
        </nav>

        {settingsItem ? (
          <Stop
            icon={settingsItem.icon}
            text={settingsItem.label}
            active={activePage === settingsItem.id}
            aria-current={activePage === settingsItem.id ? 'page' : undefined}
            onClick={() => go(settingsItem.id)}
            onPointerEnter={() => { if (openId) later(close, SWITCH_DELAY_MS); }}
          />
        ) : null}

        <div className="relative mt-1 shrink-0">
          <button
            type="button"
            disabled={!account}
            onClick={() => { close(); setAccountOpen((open) => !open); }}
            aria-label={account ? `Λογαριασμός: ${account.name}. ${status.label}` : status.label}
            title={account ? undefined : status.label}
            aria-expanded={account ? accountOpen : undefined}
            className={`relative grid h-11 w-11 place-items-center rounded-full ${FOCUS}`}
          >
            <span className={`grid h-9 w-9 place-items-center rounded-full border text-xs font-semibold transition-colors ${accountOpen ? 'border-slate-400 bg-white text-slate-900' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'}`}>
              {account ? initials(account.name) : <span className={`h-2.5 w-2.5 rounded-full ${CONNECTION_DOT[status.kind]}`} />}
            </span>
            {account ? <span className={`absolute bottom-0.5 right-0.5 box-content h-2.5 w-2.5 rounded-full border-2 border-slate-100 ${CONNECTION_DOT[status.kind]}`} /> : null}
          </button>
          {accountOpen && account ? (
            <div className="absolute bottom-0 left-[calc(100%+1rem)] z-50 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl animate-in fade-in slide-in-from-left-1 duration-150">
              <div className="px-3 pb-3 pt-2">
                <p className="truncate font-display text-base font-bold text-slate-900">{account.name}</p>
                <p className="text-sm text-slate-500">{account.workspace}</p>
                <p className="mt-3 flex items-start gap-2 text-xs text-slate-600">
                  <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${CONNECTION_DOT[status.kind]}`} aria-hidden />
                  <span role="status">{status.label}</span>
                </p>
              </div>
              <button type="button" onClick={account.onLogout} className={`flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50 ${FOCUS}`}>
                <LogOut size={17} aria-hidden /> Αποσύνδεση
              </button>
              <p className="px-3 pb-1 pt-2 text-[11px] text-slate-400">{APP_VERSION_LABEL}</p>
            </div>
          ) : null}
        </div>
      </aside>

      {isDocked && (shownEntry || recentItems.length > 0) ? (
        <div
          ref={panelRef}
          {...keepOpen}
          onKeyDown={(event) => panelKeys(event, backToStop)}
          role="group"
          aria-label={shownEntry && shownEntry.items.length > 1 ? shownEntry.title : 'Πρόσφατα'}
          className="flex h-full w-60 shrink-0 flex-col border-r border-slate-200 bg-slate-100 pl-1 pr-3 pt-4"
        >
          <div className="mb-2 flex h-10 items-center justify-between pl-3">
            <p className="font-display text-lg font-bold text-slate-900">{shownEntry && shownEntry.items.length > 1 ? shownEntry.title : 'Πρόσφατα'}</p>
            <IconButton icon={PanelLeftClose} label="Απόκρυψη στήλης σελίδων" size="sm" onClick={toggleDock} />
          </div>
          <div key={shownEntry?.id ?? 'recent'} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-4 animate-in fade-in duration-150">
            {shownEntry && shownEntry.items.length > 1
              ? pageRows(shownEntry.items)
              : recentItems.length > 0 ? pageRows(recentItems) : <p className="px-3 text-sm text-slate-500">Οι σελίδες που ανοίγετε θα εμφανίζονται εδώ.</p>}
          </div>
        </div>
      ) : null}

      {!isDocked && openEntry ? createPortal(
        <div
          ref={panelRef}
          {...keepOpen}
          onPointerLeave={(event) => { if (event.pointerType === 'mouse') later(() => setOpenId(null), CLOSE_DELAY_MS); }}
          onKeyDown={(event) => panelKeys(event, backToStop)}
          className="fixed z-45 pl-1.5 print:hidden"
          style={{ top: panelPos.top, left: panelPos.left }}
        >
          <div role="group" aria-label={openEntry.title} className="w-68 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl animate-in fade-in slide-in-from-left-1 duration-150">
            <div className="mb-1 flex h-9 items-center justify-between pl-3">
              <p className="font-display text-base font-bold text-slate-900">{openEntry.title}</p>
              {canDock ? <IconButton icon={PanelLeftOpen} label="Μόνιμη στήλη σελίδων" size="sm" onClick={toggleDock} /> : null}
            </div>
            <div className="space-y-0.5">{pageRows(openEntry.items)}</div>
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
