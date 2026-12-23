import React from 'react';
import { LogOut } from 'lucide-react';
import type { NavSection, SurfaceNavItem } from '../../surfaces/navConfig';
import { APP_VERSION_LABEL } from '../../features/navigation/connection';
import { formatNumber } from '../../utils/numberFormat';
import { useAuth } from '../AuthContext';
import MobileSheet from '../mobile/MobileSheet';

interface Props<P extends string> {
  sections: NavSection<P>[];
  settingsItem?: SurfaceNavItem<P>;
  activePage: P;
  workspaceLabel: string;
  badges?: Partial<Record<P, number>>;
  onNavigate: (page: P) => void;
  onLogout: () => void;
  onClose: () => void;
}

const FOOT_ROW = 'flex min-h-12 flex-1 items-center gap-2.5 rounded-xl px-3 text-left text-sm font-semibold active:bg-slate-100';

/** All pages of the app, over the page you are on: every page is an icon you learn once. */
export default function PhoneMenuSheet<P extends string>({ sections, settingsItem, activePage, workspaceLabel, badges, onNavigate, onLogout, onClose }: Props<P>) {
  const { profile } = useAuth();
  const go = (page: P) => { onClose(); onNavigate(page); };
  return (
    <MobileSheet title={profile?.full_name || 'Μενού'} description={workspaceLabel} onClose={onClose} bodyClassName="px-3 pt-3">
      <nav aria-label="Όλες οι σελίδες" className="space-y-4">
        {sections.map((section) => (
          <section key={section.title} aria-label={section.title}>
            <h3 className="px-2 pb-2 text-sm font-semibold text-slate-900">{section.title}</h3>
            <div className="grid grid-cols-4 gap-y-3">
              {section.items.map(({ id, label, short, icon: Icon }) => {
                const active = id === activePage;
                const badge = badges?.[id] ?? 0;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-label={badge > 0 ? `${label} (${formatNumber(badge)})` : label}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => go(id)}
                    className="group flex min-w-0 flex-col items-center gap-1.5 rounded-xl py-0.5 outline-hidden focus-visible:ring-2 focus-visible:ring-laurel-500"
                  >
                    <span className={`relative grid h-13 w-13 place-items-center rounded-2xl transition-colors ${active ? 'bg-laurel-100 text-laurel-700' : 'bg-slate-100 text-slate-700 group-active:bg-slate-200'}`}>
                      <Icon size={22} strokeWidth={1.75} aria-hidden />
                      {badge > 0 ? (
                        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-amber-300 px-1 text-[11px] font-semibold leading-none tabular-nums text-ink">
                          {badge > 99 ? '99+' : formatNumber(badge)}
                        </span>
                      ) : null}
                    </span>
                    <span className={`max-w-full text-center text-xs leading-tight tracking-tight max-[374px]:text-[11px] ${active ? 'font-semibold text-slate-900' : 'font-medium text-slate-600'}`}>{short ?? label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </nav>
      <div className="mt-4 flex gap-1 border-t border-slate-200 pt-2">
        {settingsItem ? (
          <button type="button" aria-current={activePage === settingsItem.id ? 'page' : undefined} onClick={() => go(settingsItem.id)} className={`${FOOT_ROW} ${activePage === settingsItem.id ? 'bg-laurel-50 text-slate-900' : 'text-slate-700'}`}>
            <settingsItem.icon size={18} className="text-slate-500" aria-hidden /> {settingsItem.label}
          </button>
        ) : null}
        <button type="button" onClick={onLogout} className={`${FOOT_ROW} text-red-700`}>
          <LogOut size={18} aria-hidden /> Αποσύνδεση
        </button>
      </div>
      <p className="px-3 pt-1 text-[11px] text-slate-400">{APP_VERSION_LABEL}</p>
    </MobileSheet>
  );
}
