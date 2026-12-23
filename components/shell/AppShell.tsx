import { formatNumber } from '../../utils/numberFormat';

import React, { useCallback, useMemo, useState } from 'react';
import { CloudOff, CloudUpload, LayoutGrid, Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../AuthContext';
import { isLocalMode } from '../../lib/supabase';
import type { NavSection, SurfaceNavItem } from '../../surfaces/navConfig';
import NavRail from '../navigation/NavRail';
import PhoneDock from '../navigation/PhoneDock';
import PhoneMenuSheet from '../navigation/PhoneMenuSheet';
import { useViewport } from './viewport';

export interface ShellConnectivity {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  triggerSync: () => void | Promise<void>;
}

export interface ShellPrimaryAction {
  label: string;
  /** One word under the button of the rail. */
  shortLabel: string;
  onClick: () => void;
  isActive?: boolean;
}

export interface AppShellProps<P extends string> {
  children?: React.ReactNode;
  activePage: P;
  onNavigate: (page: P) => void;
  sections: NavSection<P>[];
  /** Phone dock: three pages and the menu; the optional primary action is the round button beside them. */
  barItems: readonly [SurfaceNavItem<P>, SurfaceNavItem<P>, SurfaceNavItem<P>];
  primaryAction?: ShellPrimaryAction;
  /** Small label under the user's name in the menu (e.g. "Χώρος πλασιέ"). */
  workspaceLabel: string;
  connectivity: ShellConnectivity;
  badges?: Partial<Record<P, number>>;
  /** Full-screen flows (order builder) hide the phone dock. */
  hideBottomBar?: boolean;
}

// ─── Sync banner (offline / pending changes) ─────────────────────────────────
function SyncBanner({ connectivity }: { connectivity: ShellConnectivity }) {
  const { isOnline, isSyncing, pendingCount, triggerSync } = connectivity;
  if (isLocalMode || (isOnline && pendingCount === 0 && !isSyncing)) return null;
  return (
    <div
      role="status"
      className={`flex min-h-9 shrink-0 items-center justify-between gap-3 px-4 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top,0px))] text-xs font-semibold ${!isOnline ? 'bg-red-700 text-white' : 'bg-amber-300 text-ink'}`}
    >
      <span className="flex min-w-0 items-center gap-2">
        {!isOnline ? <CloudOff size={15} className="shrink-0" aria-hidden /> : isSyncing ? <RefreshCw size={15} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden /> : <CloudUpload size={15} className="shrink-0" aria-hidden />}
        <span>
          {!isOnline ? 'Εκτός σύνδεσης — οι αλλαγές αποθηκεύονται τοπικά' : isSyncing ? 'Συγχρονισμός…' : `Εκκρεμούν ${formatNumber(pendingCount)} αλλαγές`}
        </span>
      </span>
      {isOnline && !isSyncing && pendingCount > 0 && (
        <button type="button" onClick={() => void triggerSync()} className="min-h-11 shrink-0 rounded-lg bg-laurel-600 px-3 text-white transition-colors hover:bg-laurel-700 lg:min-h-8">
          Συγχρονισμός
        </button>
      )}
    </div>
  );
}

// ─── Desktop / tablet / landscape: the rail, one stop per page ──────────────
function ShellRail<P extends string>({ activePage, onNavigate, sections, primaryAction, connectivity, badges, workspaceLabel }: AppShellProps<P>) {
  const { signOut, profile } = useAuth();
  const entries = useMemo(
    () => sections.flatMap((section) => section.items).map((item) => ({ id: item.id, title: item.short ?? item.label, icon: item.icon, items: [item] })),
    [sections],
  );
  return (
    <NavRail
      entries={entries}
      activePage={activePage}
      onNavigate={onNavigate}
      badges={badges}
      primaryAction={primaryAction}
      account={{ name: profile?.full_name || 'Χρήστης', workspace: workspaceLabel, onLogout: () => signOut() }}
      connection={{ isLocalMode, isOnline: connectivity.isOnline, isSyncing: connectivity.isSyncing, pendingCount: connectivity.pendingCount }}
    />
  );
}

// ─── Phone portrait: the dock and its menu ───────────────────────────────────
function ShellDock<P extends string>({ activePage, onNavigate, barItems, primaryAction, sections, badges, workspaceLabel }: AppShellProps<P>) {
  const { signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const barIds = new Set<P>(barItems.map((item) => item.id));
  // Badges of pages that live in the menu show on the menu button itself.
  const menuBadge = sections.flatMap((section) => section.items).filter((item) => !barIds.has(item.id)).reduce((sum, item) => sum + (badges?.[item.id] || 0), 0);

  return (
    <>
      <PhoneDock
        floating={false}
        items={[
          ...barItems.map((item) => ({
            id: item.id, label: item.short ?? item.label, icon: item.icon, badge: badges?.[item.id],
            active: activePage === item.id, onSelect: () => onNavigate(item.id),
          })),
          { id: 'menu', label: 'Μενού', icon: LayoutGrid, opensWindow: true, badge: menuBadge, active: !barIds.has(activePage), onSelect: () => setMenuOpen(true) },
        ]}
        action={primaryAction ? { label: primaryAction.label, icon: Plus, tone: 'create', onSelect: primaryAction.onClick } : undefined}
      />
      {menuOpen && (
        <PhoneMenuSheet
          sections={sections}
          activePage={activePage}
          workspaceLabel={workspaceLabel}
          badges={badges}
          onNavigate={onNavigate}
          onLogout={() => signOut()}
          onClose={closeMenu}
        />
      )}
    </>
  );
}

/**
 * Shell shared by the seller and store apps: the navigation rail on desktop/tablets/landscape,
 * the dock with a menu sheet on phones. Each page owns its own scroll area.
 */
export default function AppShell<P extends string>(props: AppShellProps<P>) {
  const { children, connectivity, hideBottomBar } = props;
  const { isDesktop, hasRail } = useViewport();

  if (hasRail) {
    return (
      <div className="flex h-dvh overflow-hidden bg-slate-50 font-sans text-ink">
        <ShellRail {...props} />
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <SyncBanner connectivity={connectivity} />
          <div className={`min-h-0 flex-1 ${isDesktop ? 'p-4 xl:p-6 2xl:p-8' : 'p-0'}`}>
            <div className="mx-auto h-full w-full max-w-[1600px]">{children}</div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 text-ink">
      <SyncBanner connectivity={connectivity} />
      <main className="relative min-h-0 flex-1 overflow-hidden">{children}</main>
      {!hideBottomBar && <ShellDock {...props} />}
    </div>
  );
}
