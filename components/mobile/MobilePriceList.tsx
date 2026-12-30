import { productTraitTest } from '../../utils/skuTraits';
import { ThemeFilter } from '../catalog/ProductClassificationFilters';
import { getProductTheme, getReligiousCollectionIds, productThemeLabel, type ProductTheme } from '../../features/products/productThemes';
import UnassignedCollectionSelect from '../catalog/UnassignedCollectionSelect';
import { getProductCollectionOptions, matchesProductCollection } from '../../utils/productCollectionScopes';
import { formatCount, formatNumber } from '../../utils/numberFormat';

import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/supabase';
import { FolderKanban, ListPlus, Plus, Printer, ScrollText, SearchX, SlidersHorizontal, X } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import { useUI } from '../UIProvider';
import MobileScreenHeader from './MobileScreenHeader';
import MobileSheet from './MobileSheet';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import IliosLoader from '../ui/IliosLoader';
import { Button, FilterChip, SearchField, SegmentedControl } from '../ui/kit';
import { PriceListPrintData } from '../PriceListPrintView';

interface Props {
    onPrint?: (data: PriceListPrintData) => void;
}

export default function MobilePriceList({ onPrint }: Props) {
    const { data: products } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
    const { data: collections } = useQuery({ queryKey: ['collections'], queryFn: api.getCollections });
    
    const collectionOptions = useMemo(() => getProductCollectionOptions(products || [], collections || []), [products, collections]);
    const [themeFilter, setThemeFilter] = useState('all');
    const religiousIds = useMemo(() => getReligiousCollectionIds(collections || []), [collections]);
    const [mode, setMode] = useState<'collections' | 'custom'>('collections');
    
    // Updated to array for multiple selections
    const [selectedCollectionIds, setSelectedCollectionIds] = useState<string[]>([]);
    
    const [customList, setCustomList] = useState<string[]>([]);
    const [search, setSearch] = useState('');
    const { showToast } = useUI();

    const displayedItems = useMemo(() => {
        if (!products) return [];
        let list = products.filter(p => !p.is_component);

        if (mode === 'collections') {
            if (themeFilter !== 'all') list = list.filter(product => getProductTheme(product, religiousIds) === themeFilter);
            if (selectedCollectionIds.length > 0) {
                // If collections are selected, check if product belongs to ANY of them
                list = list.filter(p => selectedCollectionIds.some(id => matchesProductCollection(p, id)));
            }
            if (search) {
                const lower = search.toLowerCase();
                list = list.filter(p => productTraitTest(search)?.(p) ?? (p.sku.toLowerCase().includes(lower) || p.category.toLowerCase().includes(lower)));
            }
        } else {
            if (search) {
                const lower = search.toLowerCase();
                list = list.filter(p => productTraitTest(search)?.(p) ?? (p.sku.toLowerCase().includes(lower) || p.category.toLowerCase().includes(lower))).slice(0, 20);
            } else {
                list = list.filter(p => customList.includes(p.sku));
            }
        }
        return list.sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
    }, [products, mode, selectedCollectionIds, customList, search, themeFilter, religiousIds]);

    const toggleCustomItem = (sku: string) => {
        setCustomList(prev => prev.includes(sku) ? prev.filter(s => s !== sku) : [...prev, sku]);
        if (search) showToast(customList.includes(sku) ? 'Αφαιρέθηκε.' : 'Προστέθηκε.', 'success');
    };

    const toggleCollection = (id: string) => {
        setSelectedCollectionIds(prev => 
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const clearCollections = () => {
        setSelectedCollectionIds([]);
    };

    const clearCustomList = () => { setCustomList([]); showToast('Η λίστα καθαρίστηκε.', 'info'); };

    const handlePrint = () => {
        const itemsToPrint = mode === 'custom' ? products?.filter(p => customList.includes(p.sku)) || [] : displayedItems;
        const items = itemsToPrint.map(p => {
            const variantMap: Record<string, number> = {};
            if (p.variants && p.variants.length > 0) {
                p.variants.forEach(v => {
                    const price = v.selling_price || p.selling_price || 0;
                    if (price > 0) variantMap[v.suffix] = price;
                });
            } else if ((p.selling_price || 0) > 0) {
                variantMap[''] = p.selling_price;
            }
            const priceToSuffixes: Record<number, string[]> = {};
            Object.entries(variantMap).forEach(([suffix, price]) => {
                if (!priceToSuffixes[price]) priceToSuffixes[price] = [];
                priceToSuffixes[price].push(suffix);
            });
            const priceGroups = Object.entries(priceToSuffixes).map(([priceStr, suffixes]) => ({
                price: parseFloat(priceStr),
                suffixes: suffixes.sort()
            })).sort((a, b) => a.price - b.price);
            return { skuBase: p.sku, category: p.category, priceGroups };
        }).sort((a, b) => a.skuBase.localeCompare(b.skuBase, undefined, { numeric: true }));

        const dateStr = new Date().toLocaleDateString('el-GR');
        let title = 'Τιμοκατάλογος';
        if (mode === 'custom') title = 'Επιλεγμένα Είδη';
        else if (selectedCollectionIds.length > 0) {
            if (selectedCollectionIds.length === 1) {
                title = collectionOptions.find(c => c.id === selectedCollectionIds[0])?.name || 'Συλλογή';
            } else {
                title = 'Επιλεγμένες συλλογές / ομάδες ειδών';
            }
        }

        if (items.length === 0) { showToast("Δεν υπάρχουν είδη.", "error"); return; }
        if (onPrint) onPrint({ title: `${title} - ${dateStr}`, subtitle: `${formatNumber(items.length)} Κωδικοί`, filtersInfo: mode === 'collections' ? collectionOptions.filter(option => selectedCollectionIds.includes(option.id)).map(option => option.name).concat(themeFilter === 'all' ? [] : [`Θέμα: ${productThemeLabel(themeFilter as ProductTheme)}`]).join(', ') : undefined, date: dateStr, items });
    };

    const [showFilters, setShowFilters] = useState(false);
    const unassignedId = selectedCollectionIds.find(id => id.startsWith('none')) || '';
    const sheetFilterCount = (themeFilter !== 'all' ? 1 : 0) + (unassignedId ? 1 : 0);

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <MobileScreenHeader
                icon={ScrollText}
                title="Τιμοκατάλογος"
                right={<Button variant="primary" icon={Printer} className="h-11" onClick={handlePrint}>Εκτύπωση</Button>}
            />

            <div className="shrink-0 space-y-3 border-b border-slate-200 bg-white px-4 py-3">
                <SegmentedControl<'collections' | 'custom'>
                    label="Τρόπος επιλογής"
                    className="flex w-full [&>button]:h-9! [&>button]:flex-1"
                    value={mode}
                    options={[
                        { value: 'collections', label: 'Συλλογές', icon: FolderKanban },
                        { value: 'custom', label: 'Επιλογή', icon: ListPlus, count: customList.length },
                    ]}
                    onChange={(value) => { setMode(value); setSearch(''); }}
                />
                <div className="flex gap-2">
                    <SearchField skuAware
                        size="lg"
                        className="flex-1"
                        label={mode === 'custom' ? 'Αναζήτηση για προσθήκη' : 'Αναζήτηση στη λίστα'}
                        placeholder={mode === 'custom' ? 'Αναζήτηση για προσθήκη…' : 'Κωδικός, κατηγορία…'}
                        value={search}
                        onChange={setSearch}
                    />
                    {mode === 'collections' && (
                        <button
                            type="button"
                            onClick={() => setShowFilters(true)}
                            aria-label={sheetFilterCount > 0 ? `Φίλτρα, ${formatCount(sheetFilterCount, 'ενεργό', 'ενεργά')}` : 'Φίλτρα'}
                            className={`inline-flex h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${sheetFilterCount > 0 ? 'border-laurel-500 bg-laurel-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600'}`}
                        >
                            <SlidersHorizontal size={18} aria-hidden />
                            {sheetFilterCount > 0 && <span className="tabular-nums">{formatNumber(sheetFilterCount)}</span>}
                        </button>
                    )}
                </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
                {mode === 'collections' && (
                    <div role="group" aria-label="Συλλογές" className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-3">
                        <FilterChip className="h-11" active={selectedCollectionIds.length === 0} onClick={clearCollections}>Όλα</FilterChip>
                        {collectionOptions.filter(option => !option.id.startsWith('none')).map(c => (
                            <FilterChip key={c.id} className="h-11" active={selectedCollectionIds.includes(c.id)} onClick={() => toggleCollection(c.id)}>{c.name}</FilterChip>
                        ))}
                    </div>
                )}

                {!products ? (
                    <IliosLoader variant="section" detail="Τιμοκατάλογος" />
                ) : displayedItems.length === 0 ? (
                    <EmptyState
                        icon={mode === 'custom' && !search ? ListPlus : SearchX}
                        variant="plain"
                        title={mode === 'custom' && !search ? 'Η λίστα είναι κενή.' : 'Κανένα αποτέλεσμα.'}
                        hint={mode === 'custom' && !search ? 'Αναζητήστε κωδικούς για να τους προσθέσετε.' : undefined}
                    />
                ) : (
                    <>
                        <div className="flex min-h-11 items-center justify-between gap-2 px-4">
                            <p className="text-xs tabular-nums text-slate-500">{formatCount(displayedItems.length, 'κωδικός', 'κωδικοί')}</p>
                            {mode === 'custom' && !search && <Button variant="danger-quiet" className="-mr-3 h-11 px-3" onClick={clearCustomList}>Καθαρισμός λίστας</Button>}
                        </div>
                        <ul className="divide-y divide-slate-100 border-y border-slate-200 bg-white">
                            {displayedItems.map((p) => {
                                const hasVariants = p.variants && p.variants.length > 0;
                                let priceDisplay = '';
                                if (hasVariants) {
                                    const prices = p.variants?.map(v => v.selling_price || 0).filter(p => p > 0);
                                    if (prices && prices.length > 0) {
                                        const min = Math.min(...prices);
                                        const max = Math.max(...prices);
                                        priceDisplay = min === max ? formatCurrency(min) : `${formatCurrency(min)} – ${formatCurrency(max)}`;
                                    }
                                } else if (p.selling_price > 0) priceDisplay = formatCurrency(p.selling_price);
                                const isSelected = customList.includes(p.sku);
                                return (
                                    <li key={p.sku} className={`flex min-h-14 items-center gap-3 py-2 pl-4 [content-visibility:auto] [contain-intrinsic-size:auto_3.5rem] ${mode === 'custom' ? 'pr-2' : 'pr-4'}`}>
                                        <div className="min-w-0 flex-1">
                                            <SkuColorizedText sku={p.sku} suffix="" gender={p.gender} className="text-sm" />
                                            <div className="truncate text-xs text-slate-500">{p.category}</div>
                                        </div>
                                        <span className={`shrink-0 text-sm font-semibold tabular-nums ${priceDisplay ? 'text-slate-900' : 'text-amber-700'}`}>{priceDisplay || 'Χωρίς τιμή'}</span>
                                        {mode === 'custom' && (
                                            <button
                                                type="button"
                                                aria-label={isSelected ? `Αφαίρεση ${p.sku}` : `Προσθήκη ${p.sku}`}
                                                onClick={() => toggleCustomItem(p.sku)}
                                                className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${isSelected ? 'text-red-700 active:bg-red-50' : 'text-slate-700 active:bg-slate-100'}`}
                                            >
                                                {isSelected ? <X size={18} aria-hidden /> : <Plus size={18} aria-hidden />}
                                            </button>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                )}
            </div>

            {showFilters && (
                <MobileSheet
                    icon={SlidersHorizontal}
                    title="Φίλτρα"
                    onClose={() => setShowFilters(false)}
                    bodyClassName="space-y-5 p-5 [&_select]:h-12"
                    footer={(
                        <>
                            <Button variant="quiet" size="lg" disabled={sheetFilterCount === 0} onClick={() => { setThemeFilter('all'); setSelectedCollectionIds(previous => previous.filter(id => !id.startsWith('none'))); }}>Καθαρισμός</Button>
                            <Button variant="primary" size="lg" className="flex-1" onClick={() => setShowFilters(false)}>Εμφάνιση {formatCount(displayedItems.length, 'κωδικού', 'κωδικών')}</Button>
                        </>
                    )}
                >
                    <ThemeFilter value={themeFilter} onChange={setThemeFilter} />
                    <UnassignedCollectionSelect options={collectionOptions} value={unassignedId} onChange={value => setSelectedCollectionIds(previous => [...previous.filter(id => !id.startsWith('none')), ...(value.startsWith('none') ? [value] : [])])} />
                </MobileSheet>
            )}
        </div>
    );
}
