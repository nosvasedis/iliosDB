import React from 'react';
import { ChevronRight, Database, Factory, Search, Warehouse } from 'lucide-react';
import { useAuth } from '../AuthContext';
import type { EmployeePage } from '../../surfaces/pageIds';

interface Props {
    onNavigate: (page: EmployeePage) => void;
}

const ShortcutTile = ({ icon: Icon, label, description, iconTone, onClick }: {
    icon: React.ElementType; label: string; description: string; iconTone: string; onClick: () => void;
}) => (
    <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 active:scale-[0.99] lg:p-4"
    >
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconTone}`}><Icon size={19} /></span>
        <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-bold text-slate-900">{label}</span>
            <span className="block truncate text-[11px] font-medium text-slate-500">{description}</span>
        </span>
        <ChevronRight size={17} className="shrink-0 text-slate-300" />
    </button>
);

export default function EmployeeDashboard({ onNavigate }: Props) {
    const { profile } = useAuth();
    const firstName = (profile?.full_name || '').trim().split(/\s+/)[0];
    const greeting = new Date().getHours() < 12 ? 'Καλημέρα' : 'Καλησπέρα';
    const todayLabel = new Intl.DateTimeFormat('el-GR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

    return (
        <div className="h-full overflow-y-auto overscroll-contain custom-scrollbar">
            <div className="mx-auto w-full max-w-6xl space-y-3 p-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))] min-[400px]:space-y-4 min-[400px]:p-4 lg:space-y-5 lg:p-0">

                {/* ── Hero ─────────────────────────────────────────────────── */}
                <section className="relative isolate overflow-hidden rounded-3xl bg-linear-to-br from-[#1c2812] via-[#0b1204] to-[#060b00] p-4 text-white shadow-lg shadow-[#060b00]/15 ring-1 ring-inset ring-white/10 min-[400px]:p-5 lg:p-7">
                    <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 -z-10 h-56 w-56 rounded-full bg-amber-400/15 blur-3xl" />
                    <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 -z-10 h-48 w-48 rounded-full bg-emerald-500/10 blur-3xl" />
                    <div aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-linear-to-r from-emerald-400 via-teal-400 to-amber-300" />
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300/90">Κατάστημα · {todayLabel}</p>
                    <h1 className="mt-1 truncate text-2xl font-black leading-tight lg:text-3xl">{greeting}{firstName ? `, ${firstName}` : ''}</h1>
                </section>

                {/* ── Product search shortcut ──────────────────────────────── */}
                <button
                    type="button"
                    onClick={() => onNavigate('registry')}
                    className="flex h-12 w-full items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 text-left text-[14px] font-medium text-slate-400 shadow-xs active:scale-[0.99] lg:h-14"
                >
                    <Search size={17} className="shrink-0" />
                    <span className="flex-1 truncate">Αναζήτηση προϊόντος, τιμής ή διαθεσιμότητας…</span>
                    <ChevronRight size={17} className="shrink-0 text-slate-300" />
                </button>

                <section className="space-y-2">
                    <h2 className="px-1 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Γρήγορη πρόσβαση</h2>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        <ShortcutTile icon={Database} label="Προϊόντα & Τιμές" description="Λιανικές τιμές, απόθεμα, ετικέτες" iconTone="bg-violet-50 text-violet-600" onClick={() => onNavigate('registry')} />
                        <ShortcutTile icon={Factory} label="Ροή Παραγωγής" description="Συναρμολόγηση, συσκευασία, έτοιμα" iconTone="bg-pink-50 text-pink-600" onClick={() => onNavigate('production')} />
                        <ShortcutTile icon={Warehouse} label="Αποθήκη" description="Υπόλοιπα & κινήσεις" iconTone="bg-teal-50 text-teal-600" onClick={() => onNavigate('inventory')} />
                    </div>
                </section>
            </div>
        </div>
    );
}
