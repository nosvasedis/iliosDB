import React, { useMemo, useState } from 'react';
import { ChevronDown, Filter } from 'lucide-react';
import { SearchField, SegmentedControl } from './ui/kit';
import { normCustomerKey, type PurchaseOrderFilterTab } from '../utils/supplierOrderCustomerFilter';

interface Props {
    uniqueCustomers: string[];
    tab: PurchaseOrderFilterTab;
    onTabChange: (t: PurchaseOrderFilterTab) => void;
    pickedKeys: Set<string>;
    onTogglePicked: (displayName: string) => void;
    expanded: boolean;
    onToggleExpanded: () => void;
    layout: 'desktop' | 'mobile';
}

const TAB_LABELS: Record<PurchaseOrderFilterTab, string> = {
    all: 'Όλοι',
    exclude: 'Εξαίρεση',
    include_only: 'Μόνο…',
};

export default function PurchaseOrderCustomerFilterBar({
    uniqueCustomers,
    tab,
    onTabChange,
    pickedKeys,
    onTogglePicked,
    expanded,
    onToggleExpanded,
    layout,
}: Props) {
    const [q, setQ] = useState('');
    const isDesktop = layout === 'desktop';

    const filteredCustomers = useMemo(() => {
        const t = q.trim().toLowerCase();
        if (!t) return uniqueCustomers;
        return uniqueCustomers.filter(c => c.toLowerCase().includes(t) || normCustomerKey(c).includes(normCustomerKey(q)));
    }, [uniqueCustomers, q]);

    if (uniqueCustomers.length === 0) return null;

    return (
        <div className="rounded-xl border border-slate-200 bg-white">
            <button
                type="button"
                onClick={onToggleExpanded}
                className={`flex w-full min-w-0 items-center gap-2 rounded-xl px-3 text-left text-sm transition-colors hover:bg-slate-50 ${isDesktop ? 'h-10' : 'h-12'}`}
                aria-expanded={expanded}
            >
                <Filter size={16} className={`shrink-0 ${tab === 'all' ? 'text-slate-400' : 'text-laurel-600'}`} aria-hidden="true" />
                <span className="min-w-0 truncate font-semibold text-slate-800">Φίλτρο πελατών</span>
                <span className={`ml-auto shrink-0 text-xs ${tab === 'all' ? 'text-slate-500' : 'rounded-md bg-laurel-50 px-2 py-1 font-semibold text-laurel-700'}`}>
                    {tab === 'all' ? 'Όλοι οι πελάτες' : `${TAB_LABELS[tab].replace('…', '')} · ${pickedKeys.size}`}
                </span>
                <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>

            {expanded && (
                <div className="space-y-3 border-t border-slate-100 p-3">
                    <p className="text-xs text-slate-600">
                        Ισχύει μόνο για τη μαζική προσθήκη («Όλα»). Ανά SKU, χρησιμοποιήστε τα τικ στην ανάλυση.
                    </p>
                    <SegmentedControl<PurchaseOrderFilterTab>
                        label="Πελάτες στη μαζική προσθήκη"
                        value={tab}
                        onChange={onTabChange}
                        options={(Object.keys(TAB_LABELS) as PurchaseOrderFilterTab[]).map((value) => ({ value, label: TAB_LABELS[value] }))}
                    />

                    {tab !== 'all' && (
                        <>
                            <SearchField
                                label="Αναζήτηση πελάτη"
                                placeholder={tab === 'exclude' ? 'Αναζήτηση για εξαίρεση…' : 'Αναζήτηση πελατών…'}
                                value={q}
                                onChange={setQ}
                                size={isDesktop ? 'md' : 'lg'}
                            />
                            <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto custom-scrollbar" role="list">
                                {filteredCustomers.length === 0 && (
                                    <li className="py-3 text-center text-sm text-slate-500">Δεν βρέθηκαν.</li>
                                )}
                                {filteredCustomers.map(display => {
                                    const k = normCustomerKey(display);
                                    return (
                                        <li key={k}>
                                            <label className={`flex cursor-pointer touch-manipulation items-center gap-2.5 px-1 text-sm transition-colors hover:bg-slate-50 ${isDesktop ? 'py-1.5' : 'min-h-11'}`}>
                                                <input
                                                    type="checkbox"
                                                    checked={pickedKeys.has(k)}
                                                    onChange={() => onTogglePicked(display)}
                                                    className={`shrink-0 accent-ink ${isDesktop ? 'h-4 w-4' : 'h-5 w-5'}`}
                                                />
                                                <span className="min-w-0 flex-1 truncate text-slate-800">{display}</span>
                                            </label>
                                        </li>
                                    );
                                })}
                            </ul>
                            <p className="text-xs text-slate-600">
                                {tab === 'exclude'
                                    ? 'Οι τσεκαρισμένοι πελάτες αποκλείονται από τη μαζική προσθήκη (όχι από χειροκίνητα τικ ανά SKU).'
                                    : 'Μόνο οι τσεκαρισμένοι πελάτες μετράνε στη μαζική προσθήκη. Αν δεν επιλέξετε κανέναν, η «Όλα» δεν προσθέτει γραμμές από εκκρεμείς/παραγωγή.'}
                            </p>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
