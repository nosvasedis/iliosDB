import React from 'react';
import { useAuth } from '../AuthContext';
import BrandMark from '../ui/BrandMark';
import { ScanButton, SearchField } from './PageHeader';
import { useViewport } from './viewport';

/** Top of a home page: who you are, what day it is, and the search that answers in place. */
export default function HomeHeader({ search, onSearch, onScan, actions }: { search: string; onSearch: (value: string) => void; onScan: () => void; actions?: React.ReactNode }) {
    const { profile } = useAuth();
    const { hasRail } = useViewport();
    const firstName = (profile?.full_name || '').trim().split(/\s+/)[0];
    const today = new Intl.DateTimeFormat('el-GR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
    return (
        <header className="shrink-0 bg-slate-50 px-3 pb-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] min-[400px]:px-4 lg:px-1 lg:pt-1">
            <div className="flex items-center gap-3">
                {/* The rail already carries the mark. */}
                {hasRail ? null : <BrandMark size={44} />}
                <div className="min-w-0 flex-1">
                    <h1 className="truncate font-display text-2xl font-bold leading-tight text-slate-900">{new Date().getHours() < 12 ? 'Καλημέρα' : 'Καλησπέρα'}{firstName ? `, ${firstName}` : ''}</h1>
                    <p className="truncate text-sm text-slate-500 first-letter:uppercase">{today}</p>
                </div>
                {actions}
            </div>
            <div className="mt-4 flex"><SearchField value={search} onChange={onSearch} placeholder="Κωδικός για τιμή και απόθεμα…" trailing={<ScanButton onClick={onScan} />} /></div>
        </header>
    );
}
