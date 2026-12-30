import { skuTraitTest } from '../../utils/skuTraits';
import { useSettings } from '../../hooks/api/useSettings';
import { getWholesaleMethod, getWholesaleMethodLabel } from '../../utils/pricingRules';
import { formatDecimal } from '../../utils/numberFormat';

import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/supabase';
import { Euro, SearchX } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import MobileScreenHeader from './MobileScreenHeader';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import IliosLoader from '../ui/IliosLoader';
import { Button, SearchField } from '../ui/kit';

const LIST_LIMIT = 50;

export default function MobilePricing() {
    const { data: products } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
    const { data: settings } = useSettings();
    const [search, setSearch] = useState('');

    const pricingList = useMemo(() => {
        if (!products) return [];
        const lower = search.toLowerCase();
        const hasTraits = skuTraitTest(search);
        const flatList: any[] = [];

        products.forEach(p => {
            if (p.is_component) return;

            const matchesSearch = !search || (hasTraits ? hasTraits({ sku: p.sku, product: p }) : p.sku.toLowerCase().includes(lower) || p.category.toLowerCase().includes(lower));
            
            // If the product has variants, we list the variants instead of the master container
            if (p.variants && p.variants.length > 0) {
                p.variants.forEach(v => {
                    const fullSku = p.sku + v.suffix;
                    // Check search against full SKU or category or description
                    if (!search || (hasTraits ? hasTraits({ sku: p.sku, suffix: v.suffix, product: p }) : fullSku.toLowerCase().includes(lower) || p.category.toLowerCase().includes(lower) || (v.description && v.description.toLowerCase().includes(lower)))) {
                        const cost = v.active_price || 0;
                        const price = v.selling_price || 0;
                        const margin = price > 0 ? ((price - cost) / price) * 100 : 0;
                        
                        flatList.push({
                            sku: fullSku,
                            category: p.category,
                            description: v.description || v.suffix,
                            cost,
                            price,
                            margin,
                            isVariant: true
                        });
                    }
                });
            } else {
                // If NO variants, it's a simple product, list the master
                if (matchesSearch) {
                    const cost = p.active_price || 0;
                    const price = p.selling_price || 0;
                    const margin = price > 0 ? ((price - cost) / price) * 100 : 0;

                    flatList.push({
                        sku: p.sku,
                        category: p.category,
                        description: 'Βασικό',
                        cost,
                        price,
                        margin,
                        isVariant: false
                    });
                }
            }
        });

        // Limit for performance
        return flatList.slice(0, LIST_LIMIT);
    }, [products, search]);

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <MobileScreenHeader icon={Euro} title="Τιμολόγηση" />

            <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3">
                <SearchField skuAware size="lg" label="Αναζήτηση κωδικού" placeholder="Κωδικός, κατηγορία, περιγραφή…" value={search} onChange={setSearch} />
                {settings && <p className="mt-2 text-xs text-slate-500">Σενάριο για νέες τιμές: <span className="font-semibold text-slate-700">{getWholesaleMethodLabel(getWholesaleMethod(settings))}</span></p>}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pb-4">
                {!products ? (
                    <IliosLoader variant="section" detail="Τιμολόγηση" />
                ) : pricingList.length === 0 ? (
                    <EmptyState
                        icon={SearchX}
                        variant="plain"
                        title="Δεν βρέθηκαν προϊόντα."
                        action={search ? <Button className="h-11" onClick={() => setSearch('')}>Καθαρισμός αναζήτησης</Button> : undefined}
                    />
                ) : (
                    <>
                        <ul className="divide-y divide-slate-100 border-b border-slate-200 bg-white">
                            {pricingList.map(item => (
                                <li key={item.sku} className="flex items-start justify-between gap-3 px-4 py-3">
                                    <div className="min-w-0">
                                        <SkuColorizedText sku={item.sku} className="text-base" />
                                        <div className="truncate text-xs text-slate-500">{item.category} · {item.description}</div>
                                        <div className="mt-1 text-xs tabular-nums text-slate-500">Κόστος <span className="font-medium text-slate-700">{formatCurrency(item.cost)}</span></div>
                                    </div>
                                    <div className="shrink-0 text-right">
                                        <div className="text-xs text-slate-500">Χονδρική</div>
                                        <div className={`text-base font-semibold leading-tight tabular-nums ${item.price > 0 ? 'text-slate-900' : 'text-amber-700'}`}>{item.price > 0 ? formatCurrency(item.price) : 'Χωρίς τιμή'}</div>
                                        {item.price > 0 && (
                                            <div className="mt-1 text-xs text-slate-500">
                                                Περιθώριο <span className={`font-semibold tabular-nums ${item.margin < 30 ? 'text-red-700' : item.margin < 50 ? 'text-amber-700' : 'text-emerald-700'}`}>{formatDecimal(item.margin, 1)}%</span>
                                            </div>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                        {pricingList.length === LIST_LIMIT && (
                            <p className="px-4 py-4 text-center text-xs text-slate-500">Εμφανίζονται οι πρώτοι {LIST_LIMIT} κωδικοί. Αναζητήστε για συγκεκριμένο κωδικό.</p>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
