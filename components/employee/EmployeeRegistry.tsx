import { useCollections } from '../../hooks/api/useCollections';
import { PRODUCT_THEMES, productThemeLabel, type ProductTheme } from '../../features/products/productThemes';
import { focusQuery } from '../../features/catalog/catalogSearch';
import React, { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Gender, Product, ProductVariant } from '../../types';
import { findProductByScannedCode } from '../../utils/pricingEngine';
import { useProducts } from '../../hooks/api/useProducts';
import { useMaterials } from '../../hooks/api/useMaterials';
import { useUI } from '../UIProvider';
import BarcodeScanner from '../BarcodeScanner';
import IliosLoader from '../ui/IliosLoader';
import CatalogHeader, { useCatalogDensity, useCatalogSections } from '../catalog/CatalogHeader';
import { usePriceMode } from '../catalog/priceMode';
import CatalogProductGrid from '../catalog/CatalogProductGrid';
import { VariantDot } from '../catalog/VariantDot';
import { ActiveChip, CatalogEmpty, FilterSection, FilterSheet, FilterToggle, QuickFilter, optionClass } from '../catalog/catalogUi';
import EmployeeProductDetails from './EmployeeProductDetails';
import { getStoreCatalogIndex, PlatingFilter, selectStoreCatalog, StonesFilter, StoreCatalogFilters } from './storeCatalog';

interface Props {
    setPrintItems?: (items: { product: Product; variant?: ProductVariant; quantity: number, format?: 'standard' | 'simple' | 'retail' }[]) => void;
}

type Facets = Omit<StoreCatalogFilters, 'search' | 'group'>;
const DEFAULT_FACETS: Facets = { gender: 'All', theme: 'all', stones: 'all', plating: 'all', onlyInStock: false, sortBy: 'sku' };

const STONE_OPTS: Array<{ v: StonesFilter; l: string }> = [{ v: 'all', l: 'Όλα' }, { v: 'with', l: 'Με πέτρες' }, { v: 'without', l: 'Χωρίς πέτρες' }];
const PLATING_OPTS: Array<{ v: PlatingFilter; l: string }> = [
    { v: 'all', l: 'Όλα' }, { v: 'lustre', l: 'Λουστρέ / Πατίνα' }, { v: 'gold', l: 'Επίχρυσο' }, { v: 'platinum', l: 'Επιπλατινωμένο' },
];

const PLATING_DOT: Record<PlatingFilter, string> = { all: '', lustre: '', gold: 'X', platinum: 'H' };

const EMPTY: Product[] = [];

export default function EmployeeRegistry({ setPrintItems }: Props) {
    const { data: products, isLoading } = useProducts();
    const { data: materials } = useMaterials();
    const { data: collections } = useCollections();
    const { showToast } = useUI();
    const prices = usePriceMode();

    const [search, setSearch] = useState('');
    const [group, setGroup] = useState('All');
    const [facets, setFacets] = useState<Facets>(DEFAULT_FACETS);
    const [showFilters, setShowFilters] = useState(false);
    const [showScanner, setShowScanner] = useState(false);
    const [scanned, setScanned] = useState<{ product: Product; variantIndex: number } | null>(null);
    const [dense, toggleDensity] = useCatalogDensity();
    const closeFilters = useCallback(() => setShowFilters(false), []);

    const setFacet = useCallback(<K extends keyof Facets>(key: K, value: Facets[K]) => {
        setFacets((prev) => ({ ...prev, [key]: value }));
    }, []);

    const index = useMemo(() => getStoreCatalogIndex(products || EMPTY, materials || []), [products, materials]);
    const filters = useDeferredValue(useMemo<StoreCatalogFilters>(() => ({ ...facets, search, group }), [facets, search, group]));
    const all = useMemo(() => index.entries.map((entry) => entry.product), [index]);
    const matching = useMemo(() => selectStoreCatalog(index, { ...filters, gender: 'All', group: 'All' }, collections || [], prices.multiplier), [index, filters, collections, prices.multiplier]);
    const { products: filtered, sections } = useCatalogSections({
        all, matching, gender: facets.gender, group, applied: { gender: filters.gender, group: filters.group },
        onGender: (gender) => setFacet('gender', gender), onGroup: setGroup,
    });
    const query = useMemo(() => focusQuery(filters.search, { inStock: filters.onlyInStock, finish: PLATING_DOT[filters.plating] || null }), [filters]);
    const resetKey = JSON.stringify(filters);
    const elsewhere = useMemo(
        () => (filtered.length > 0 ? 0 : selectStoreCatalog(index, { ...DEFAULT_FACETS, search: filters.search, group: 'All' }, [], prices.multiplier).length),
        [filtered, index, filters.search, prices.multiplier],
    );

    const activeCount = [facets.theme !== 'all', facets.stones !== 'all', facets.plating !== 'all', facets.onlyInStock].filter(Boolean).length;
    const clearAll = () => setFacets((prev) => ({ ...DEFAULT_FACETS, gender: prev.gender, sortBy: prev.sortBy }));
    // Everything, sections included; the search stays.
    const dropAll = () => { clearAll(); setFacet('gender', 'All'); setGroup('All'); };

    const handleScan = (code: string) => {
        if (!products) return;
        const match = findProductByScannedCode(code, all) ?? findProductByScannedCode(code, products);
        if (match) {
            setShowScanner(false);
            setScanned({ product: match.product, variantIndex: Math.max(0, (match.product.variants || []).findIndex((variant) => variant.suffix === (match.variant?.suffix || ''))) });
        } else {
            showToast(`Ο κωδικός ${code} δεν βρέθηκε.`, 'error');
        }
    };

    if (isLoading && !products) return <IliosLoader shape="cards" withHeader variant="section" detail="Προϊόντα" className="h-full" />;

    const quick = (
        <>
            <QuickFilter active={facets.onlyInStock} onClick={() => setFacet('onlyInStock', !facets.onlyInStock)}>Διαθέσιμα</QuickFilter>
            <QuickFilter active={facets.sortBy === 'created_at'} onClick={() => setFacet('sortBy', facets.sortBy === 'created_at' ? 'sku' : 'created_at')}>Νεότερα πρώτα</QuickFilter>
            {PLATING_OPTS.filter((option) => option.v !== 'all').map((option) => (
                <QuickFilter key={option.v} active={facets.plating === option.v} onClick={() => setFacet('plating', facets.plating === option.v ? 'all' : option.v)}>
                    <VariantDot metal={PLATING_DOT[option.v]} size={15} />{option.l}
                </QuickFilter>
            ))}
            {facets.theme !== 'all' && <ActiveChip label={productThemeLabel(facets.theme as ProductTheme)} onClear={() => setFacet('theme', 'all')} />}
            {facets.stones !== 'all' && <ActiveChip label={STONE_OPTS.find((o) => o.v === facets.stones)?.l || ''} onClear={() => setFacet('stones', 'all')} />}
        </>
    );

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <div className="flex min-h-0 flex-1">
                <CatalogProductGrid
                    products={filtered}
                    allProducts={all}
                    resetKey={resetKey}
                    priceMultiplier={prices.multiplier}
                    query={query}
                    dense={dense}
                    header={({ folded }) => (
                        <CatalogHeader
                            title="Προϊόντα & Τιμές"
                            count={filtered.length}
                            note={prices.note}
                            search={search}
                            onSearch={setSearch}
                            onScan={() => setShowScanner(true)}
                            filters={{ count: activeCount, open: showFilters, onToggle: () => setShowFilters((open) => !open) }}
                            dense={dense}
                            onDensity={toggleDensity}
                            sections={sections}
                            quick={quick}
                            folded={folded}
                        />
                    )}
                    empty={<CatalogEmpty search={filters.search} elsewhere={elsewhere} hasFilters={activeCount > 0 || group !== 'All' || facets.gender !== 'All'} onDropFilters={dropAll} onReset={() => { dropAll(); setSearch(''); }} />}
                    renderProduct={({ show, close, step, ...opened }) => (
                        <EmployeeProductDetails {...opened} products={all} onSelectProduct={show} onClose={close} onStep={step} setPrintItems={setPrintItems} />
                    )}
                />

            {showFilters && (
                <FilterSheet resultCount={filtered.length} activeCount={activeCount} onClear={clearAll} onClose={closeFilters}>
                    <FilterSection title="Ταξινόμηση">
                        <button type="button" onClick={() => setFacet('sortBy', 'sku')} className={optionClass(facets.sortBy === 'sku')}>Κωδικός</button>
                        <button type="button" onClick={() => setFacet('sortBy', 'created_at')} className={optionClass(facets.sortBy === 'created_at')}>Νεότερα</button>
                    </FilterSection>
                    <FilterToggle title="Μόνο διαθέσιμα" hint="Κωδικοί με απόθεμα" checked={facets.onlyInStock} onChange={(v) => setFacet('onlyInStock', v)} />
                    <FilterSection title="Θέμα">
                    <button type="button" onClick={() => setFacet('theme', 'all')} className={optionClass(facets.theme === 'all')}>Όλα</button>
                    {PRODUCT_THEMES.map((theme) => <button key={theme.id} type="button" onClick={() => setFacet('theme', theme.id)} className={optionClass(facets.theme === theme.id)}>{theme.label}</button>)}
                </FilterSection>
                    <FilterSection title="Πέτρες">
                        {STONE_OPTS.map((o) => (
                            <button key={o.v} type="button" onClick={() => setFacet('stones', o.v)} className={optionClass(facets.stones === o.v)}>{o.l}</button>
                        ))}
                    </FilterSection>
                    <FilterSection title="Φινίρισμα">
                        {PLATING_OPTS.map((o) => (
                            <button key={o.v} type="button" onClick={() => setFacet('plating', o.v)} className={optionClass(facets.plating === o.v)}>{o.v === 'all' ? null : <VariantDot metal={PLATING_DOT[o.v]} size={15} />}{o.l}</button>
                        ))}
                    </FilterSection>
                </FilterSheet>
            )}
            </div>

            {showScanner && <BarcodeScanner onScan={handleScan} onClose={() => setShowScanner(false)} />}

            {scanned && <EmployeeProductDetails {...scanned} products={all} onSelectProduct={(product, variantIndex) => setScanned({ product, variantIndex })} onClose={() => setScanned(null)} setPrintItems={setPrintItems} />}
        </div>
    );
}
