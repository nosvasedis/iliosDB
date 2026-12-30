import ProductPhoto from './products/ProductPhoto';
import { formatNumber } from '../utils/numberFormat';
import React from 'react';
import { ChevronDown, ImageIcon, Plus } from 'lucide-react';
import type { SupplierOrderGroupedNeed, SupplierOrderNeedRequirement } from '../hooks/useSupplierOrderNeeds';
import { aggregateRequirementsByCustomer, unattributedQty } from '../utils/supplierOrderNeedBreakdown';
import { quantitiesFromRequirementSelection } from '../utils/supplierOrderCustomerFilter';
import { formatOrderId } from '../utils/orderUtils';
import { Button } from './ui/kit';

type Accent = 'indigo' | 'blue';

interface Props {
    need: SupplierOrderGroupedNeed;
    /** No longer drawn: production and order needs are told apart by their section titles. */
    accent?: Accent;
    expanded: boolean;
    onToggleBreakdown: () => void;
    selectedRequirementIds: Set<string>;
    onSelectionChange: (next: Set<string>) => void;
    onAddFiltered: (qty: number, requirements: SupplierOrderNeedRequirement[]) => void;
    onNotifyZero?: () => void;
    layout: 'desktop' | 'mobile';
}

export default function PurchaseNeedRow({
    need: n,
    expanded,
    onToggleBreakdown,
    selectedRequirementIds,
    onSelectionChange,
    onAddFiltered,
    onNotifyZero,
    layout,
}: Props) {
    const extra = unattributedQty(n.totalQty, n.requirements);
    const byCustomer = aggregateRequirementsByCustomer(n.requirements);
    const hasBreakdown = n.requirements.length > 0 || extra > 0;
    const lineCount = byCustomer.length + (extra > 0 ? 1 : 0);
    const isDesktop = layout === 'desktop';

    const selectedQty = quantitiesFromRequirementSelection(n, selectedRequirementIds).totalQty;
    const addDisabled = selectedQty <= 0;

    const setAll = (v: boolean) => {
        onSelectionChange(v ? new Set(n.requirements.map((requirement) => requirement.id)) : new Set());
    };

    const toggleRequirement = (id: string) => {
        const next = new Set(selectedRequirementIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        onSelectionChange(next);
    };

    const handleAdd = () => {
        const { totalQty, requirements } = quantitiesFromRequirementSelection(n, selectedRequirementIds);
        if (totalQty <= 0) {
            onNotifyZero?.();
            return;
        }
        onAddFiltered(totalQty, requirements);
    };

    const lineLook = `flex items-center gap-2.5 text-sm ${isDesktop ? 'py-1.5' : 'min-h-11 touch-manipulation'}`;
    const breakdown = (
        <div className="mt-1 border-t border-slate-100 pt-1">
            <div className="-ml-2.5 flex">
                <Button size="sm" variant="quiet" onClick={() => setAll(true)} className={isDesktop ? '' : 'h-11!'}>Όλα</Button>
                <Button size="sm" variant="quiet" onClick={() => setAll(false)} className={isDesktop ? '' : 'h-11!'}>Κανένα</Button>
            </div>
            <ul role="list">
                {n.requirements.map((r, i) => (
                    <li key={`${r.orderId}-${i}-${r.customer}`}>
                        <label className={`${lineLook} cursor-pointer`}>
                            <input
                                type="checkbox"
                                checked={selectedRequirementIds.has(r.id)}
                                onChange={() => toggleRequirement(r.id)}
                                className={`shrink-0 accent-ink ${isDesktop ? 'h-4 w-4' : 'h-5 w-5'}`}
                            />
                            <span className="min-w-0 flex-1 truncate text-slate-800">{r.customer}</span>
                            {r.orderId ? <span className="shrink-0 font-mono text-xs text-slate-500">#{formatOrderId(r.orderId)}</span> : null}
                            <span className="w-16 shrink-0 text-right font-semibold tabular-nums text-slate-900">{formatNumber(r.quantity)} τμχ</span>
                        </label>
                    </li>
                ))}
                {extra > 0 && (
                    <li>
                        <label className={`${lineLook} text-amber-800`}>
                            <input type="checkbox" checked={false} onChange={() => undefined} disabled className={`shrink-0 ${isDesktop ? 'h-4 w-4' : 'h-5 w-5'}`} />
                            <span className="min-w-0 flex-1">Λοιπά (αναντίστοιχα)</span>
                            <span className="w-16 shrink-0 text-right font-semibold tabular-nums">{formatNumber(extra)} τμχ</span>
                        </label>
                    </li>
                )}
            </ul>
        </div>
    );

    return (
        <div className={`flex items-start gap-3 ${isDesktop ? 'px-4 py-2.5' : 'flex-wrap rounded-xl border border-slate-200 bg-white p-3'}`}>
            <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-400 ${isDesktop ? 'h-10 w-10' : 'h-12 w-12'}`}>
                {n.product?.image_url
                    ? <ProductPhoto sku={n.product.sku} src={n.product.image_url} loading="lazy" className="h-full w-full object-cover" alt="" />
                    : <ImageIcon size={isDesktop ? 16 : 20} aria-hidden="true" />}
            </span>
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-mono font-semibold text-slate-900">{n.sku}{n.variant}</span>
                    {n.size && <span className="text-xs font-medium text-slate-700">Μέγεθος {n.size}</span>}
                    {n.cordColor && <span className="text-xs text-slate-600">Κορδόνι: {n.cordColor}</span>}
                    {n.enamelColor && <span className="text-xs text-slate-600">Σμάλτο: {n.enamelColor}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                    <span>
                        <span className="font-semibold tabular-nums text-slate-900">{formatNumber(n.totalQty)}</span> τμχ συνολικά
                        {selectedQty !== n.totalQty && (
                            <> · <span className="font-semibold tabular-nums text-slate-900">{formatNumber(selectedQty)}</span> επιλεγμένα</>
                        )}
                    </span>
                    {hasBreakdown && (
                        <button
                            type="button"
                            onClick={(event) => {
                                event.stopPropagation();
                                onToggleBreakdown();
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg font-semibold text-slate-700 transition-colors hover:bg-slate-200/60 hover:text-slate-900 ${isDesktop ? 'h-7 px-1.5' : '-ml-1.5 h-11 px-1.5'}`}
                            aria-expanded={expanded}
                        >
                            Ανάλυση &amp; επιλογή{lineCount > 0 ? ` (${lineCount})` : ''}
                            <ChevronDown size={14} className={`shrink-0 text-slate-400 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                        </button>
                    )}
                </div>
                {hasBreakdown && expanded && isDesktop && breakdown}
            </div>
            <Button
                size="sm"
                icon={Plus}
                onClick={handleAdd}
                disabled={addDisabled}
                aria-label={`Προσθήκη ${formatNumber(selectedQty)} τμχ ${n.sku}${n.variant} στην εντολή`}
                className={`min-w-16 tabular-nums ${isDesktop ? 'mt-1' : 'h-11!'}`}
            >
                {formatNumber(selectedQty)}
            </Button>
            {hasBreakdown && expanded && !isDesktop && <div className="w-full">{breakdown}</div>}
        </div>
    );
}
