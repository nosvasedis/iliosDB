import React from 'react';
import { PackageOpen, RotateCcw, X } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import EmptyState from '../ui/EmptyState';
import { Button, IconButton, OVERLAY } from '../ui/kit';
import { useViewport } from '../shell/viewport';
import { formatNumber } from '../../utils/numberFormat';
import { getProductCategoryRoot } from '../../utils/productCategories';

// ─── Category grouping ────────────────────────────────────────────────────────

/** Collapses "Βραχιόλι δερμάτινο", "Βραχιόλι αλυσίδα"… into one "Βραχιόλι" chip. */
export const getCategoryGroup = getProductCategoryRoot;

export const skuCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export const optionClass = (active: boolean) =>
    `inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium outline-hidden transition-[background-color,border-color,color,scale] duration-200 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-laurel-600 lg:min-h-9 ${
        active ? 'border-laurel-600 bg-laurel-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900'
    }`;

export const FilterSection = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section>
        <h3 className="mb-2.5 text-sm font-semibold text-slate-900">{title}</h3>
        <div className="flex flex-wrap gap-2">{children}</div>
    </section>
);

/** The whole row switches, not only the small knob. */
export const FilterToggle = ({ title, hint, checked, onChange }: { title: string; hint: string; checked: boolean; onChange: (next: boolean) => void }) => (
    <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`flex w-full items-center gap-4 rounded-2xl px-4 py-3 text-left outline-hidden transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-laurel-600 ${checked ? 'bg-laurel-100' : 'bg-slate-100 hover:bg-slate-200/70'}`}
    >
        <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">{title}</span>
            <span className="block text-xs text-slate-600">{hint}</span>
        </span>
        <span aria-hidden className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors duration-200 ${checked ? 'bg-laurel-600' : 'bg-slate-400'}`}>
            <span className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${checked ? 'translate-x-5' : ''}`} />
        </span>
    </button>
);

export const ActiveChip = ({ label, onClear }: { label: string; onClear: () => void }) => (
    <button
        type="button"
        onClick={onClear}
        title="Αφαίρεση φίλτρου"
        className="inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-laurel-100 pl-3.5 pr-2.5 text-[13px] font-medium text-laurel-900 transition-colors animate-in fade-in zoom-in-95 hover:bg-laurel-200 lg:h-9"
    >
        {label}
        <X size={14} className="text-laurel-700" aria-hidden />
    </button>
);

/** A filter used so often that it stands on the page itself. */
export const QuickFilter = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button
        type="button"
        aria-pressed={active}
        onClick={onClick}
        className={`inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium outline-hidden transition-[background-color,color,scale] duration-200 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-laurel-600 lg:h-9 ${active ? 'bg-laurel-600 text-white' : 'bg-white text-slate-700 hover:bg-laurel-50 hover:text-slate-900'}`}
    >
        {children}
    </button>
);

/** Nothing fits: say which way out has results, instead of an empty page. */
export function CatalogEmpty({ search, elsewhere, hasFilters, onDropFilters, onReset }: { search: string; elsewhere: number; hasFilters: boolean; onDropFilters: () => void; onReset: () => void }) {
    return (
        <EmptyState
            icon={PackageOpen}
            variant="plain"
            title={search ? `Τίποτα για «${search}»` : 'Κανένας κωδικός με αυτά τα φίλτρα'}
            hint={hasFilters && elsewhere > 0 ? 'Χωρίς τα φίλτρα υπάρχουν αποτελέσματα.' : search ? 'Δοκιμάστε κωδικό, είδος, μέταλλο, πέτρα ή τιμή.' : undefined}
            action={hasFilters && elsewhere > 0
                ? <Button variant="primary" size="lg" onClick={onDropFilters}>Εμφάνιση {formatNumber(elsewhere)} χωρίς φίλτρα</Button>
                : search || hasFilters ? <Button size="lg" onClick={onReset}>Όλος ο κατάλογος</Button> : undefined}
        />
    );
}

/** Beside the photos on desktop, where every choice shows at once; a sheet on phones. Choices apply as they are made. */
export function FilterSheet({ title = 'Φίλτρα', resultCount, activeCount, onClear, onClose, children }: {
    title?: string;
    resultCount: number;
    activeCount: number;
    onClear: () => void;
    onClose: () => void;
    children: React.ReactNode;
}) {
    const { isDesktop } = useViewport();
    useEscapeToClose(onClose);
    const clear = <Button variant="quiet" size={isDesktop ? 'sm' : 'lg'} icon={RotateCcw} onClick={onClear} disabled={activeCount === 0}>Καθαρισμός</Button>;
    const body = <div className="custom-scrollbar min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>;

    if (isDesktop) {
        return (
            <aside aria-label={title} className="ml-5 flex w-80 shrink-0 flex-col overflow-hidden rounded-2xl bg-white animate-in fade-in slide-in-from-right-4 duration-300">
                <div className="flex items-center gap-1 pb-1 pl-5 pr-3 pt-3">
                    <h2 className="flex-1 font-display text-lg font-bold text-slate-900">{title}</h2>
                    {clear}
                    <IconButton icon={X} label="Κλείσιμο φίλτρων" onClick={onClose} />
                </div>
                {body}
            </aside>
        );
    }
    return (
        <div className="fixed inset-0 z-70 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
            <button type="button" aria-label="Κλείσιμο" onClick={onClose} className={`absolute inset-0 ${OVERLAY}`} />
            <div className="relative flex max-h-[88dvh] w-full max-w-xl flex-col rounded-t-3xl bg-white shadow-2xl animate-in slide-in-from-bottom duration-300">
                <div className="flex items-center pb-1 pl-5 pr-3 pt-3">
                    <h2 className="flex-1 font-display text-xl font-bold text-slate-900">{title}</h2>
                    <IconButton icon={X} label="Κλείσιμο" size="lg" onClick={onClose} />
                </div>
                {body}
                <div className="flex gap-2 border-t border-slate-200 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    {clear}
                    <Button variant="primary" size="lg" className="flex-1" onClick={onClose}>Εμφάνιση {formatNumber(resultCount)}</Button>
                </div>
            </div>
        </div>
    );
}
