import { PRODUCT_THEMES, productThemeLabel, type ProductTheme } from '../../features/products/productThemes';
import UnassignedCollectionSelect from '../catalog/UnassignedCollectionSelect';
import { getProductCollectionOptions } from '../../utils/productCollectionScopes';
import { focusQuery } from '../../features/catalog/catalogSearch';

import React, { useState, useMemo, useCallback, useDeferredValue } from 'react';
import { Gender, ProductionType } from '../../types';
import { findProductByScannedCode } from '../../utils/pricingEngine';
import { FINISH_CODES } from '../../constants';
import BarcodeScanner from '../BarcodeScanner';
import { useUI } from '../UIProvider';
import {
    buildSellerCatalogIndex,
    selectSellerCatalogProducts,
    SellerCatalogFilters,
    SellerCatalogIndex,
} from '../../features/sellerCatalog/selectors';
import {
    SellerCatalogCollection,
    SellerCatalogProduct,
} from '../../features/sellerCatalog/types';
import SellerProductGrid from './SellerProductGrid';
import SellerProductView from './SellerProductView';
import { usePriceMode } from '../catalog/priceMode';
import CatalogHeader, { useCatalogDensity, useCatalogSections } from '../catalog/CatalogHeader';
import { VariantDot } from '../catalog/VariantDot';
import { ActiveChip, CatalogEmpty, FilterSection, FilterSheet, FilterToggle, QuickFilter, getCategoryGroup, optionClass } from '../catalog/catalogUi';

interface Props {
    products: SellerCatalogProduct[];
    collections: SellerCatalogCollection[];
}

// The index (variant sorting + search strings) is the expensive part; build it once per snapshot,
// not every time the seller opens the catalogue.
const indexCache = new WeakMap<SellerCatalogProduct[], SellerCatalogIndex>();
const getCatalogIndex = (products: SellerCatalogProduct[]) => {
    let index = indexCache.get(products);
    if (!index) {
        index = buildSellerCatalogIndex(products, getCategoryGroup);
        indexCache.set(products, index);
    }
    return index;
};

type FacetFilters = Omit<SellerCatalogFilters, 'search' | 'categoryGroup'>;

const DEFAULT_FACETS: FacetFilters = {
    gender: 'All',
    theme: 'all',
    collection: 'All',
    finish: null,
    stone: null,
    stoneMode: 'All',
    productionType: 'All',
    onlyInStock: false,
    sortBy: 'sku',
};

// ─── Main Component ───────────────────────────────────────────────────────────
export default function SellerCatalog({ products, collections }: Props) {
    const { showToast } = useUI();
    const prices = usePriceMode();

    const [search, setSearch] = useState('');
    const [group, setGroup] = useState('All');
    const [facets, setFacets] = useState<FacetFilters>(DEFAULT_FACETS);
    const [showFilters, setShowFilters] = useState(false);
    const [showScanner, setShowScanner] = useState(false);
    const [scanned, setScanned] = useState<{ product: SellerCatalogProduct; variantIndex: number } | null>(null);
    const [dense, toggleDensity] = useCatalogDensity();
    const closeFilters = useCallback(() => setShowFilters(false), []);

    const setFacet = useCallback(<K extends keyof FacetFilters>(key: K, value: FacetFilters[K]) => {
        setFacets((prev) => ({ ...prev, [key]: value }));
    }, []);

    const catalogIndex = useMemo(() => getCatalogIndex(products), [products]);
    // Sorted variants, the same objects the cards show.
    const all = useMemo(() => catalogIndex.entries.map((entry) => entry.product), [catalogIndex]);
    const collectionOptions = useMemo(() => getProductCollectionOptions(products, collections), [products, collections]);

    // Typing and chip taps stay instant; the filter pass runs at lower priority.
    const filters = useDeferredValue(useMemo<SellerCatalogFilters>(() => ({
        ...facets,
        search: search.trim(),
        categoryGroup: group,
    }), [facets, search, group]));

    const matching = useMemo(() => selectSellerCatalogProducts(catalogIndex, { ...filters, gender: 'All', categoryGroup: 'All' }, collections, prices.multiplier), [catalogIndex, filters, collections, prices.multiplier]);
    const { products: filteredProducts, sections } = useCatalogSections({
        all, matching, gender: facets.gender, group, applied: { gender: filters.gender, group: filters.categoryGroup },
        onGender: (gender) => setFacet('gender', gender), onGroup: setGroup,
    });
    const query = useMemo(() => focusQuery(filters.search, {
        inStock: filters.onlyInStock, finish: filters.finish, stone: catalogIndex.availableStones.find((stone) => stone.code === filters.stone)?.name,
    }), [filters, catalogIndex]);
    const resetKey = JSON.stringify(filters);

    const activeCount = [
        facets.theme !== 'all', facets.collection !== 'All', facets.finish !== null, facets.stone !== null,
        facets.stoneMode !== 'All', facets.productionType !== 'All', facets.onlyInStock,
    ].filter(Boolean).length;

    const clearAll = () => setFacets((prev) => ({ ...DEFAULT_FACETS, gender: prev.gender, sortBy: prev.sortBy }));
    // Everything, sections included; the search stays.
    const dropAll = () => { clearAll(); setFacet('gender', 'All'); setGroup('All'); };

    const handleScan = (code: string) => {
        const match = findProductByScannedCode(code, all);
        if (match) {
            setShowScanner(false);
            setScanned({ product: match.product, variantIndex: Math.max(0, match.product.variants.findIndex((variant) => variant.suffix === (match.variant?.suffix || ''))) });
        } else {
            showToast(`Κωδικός ${code} δεν βρέθηκε.`, 'error');
        }
    };

    const stoneName = (code: string) => catalogIndex.availableStones.find((s) => s.code === code)?.name ?? code;

    const elsewhere = useMemo(
        () => (filteredProducts.length > 0 ? 0 : selectSellerCatalogProducts(catalogIndex, { ...DEFAULT_FACETS, search: filters.search, categoryGroup: 'All' }, [], prices.multiplier).length),
        [filteredProducts, catalogIndex, filters.search, prices.multiplier],
    );

    const quick = (
        <>
            <QuickFilter active={facets.onlyInStock} onClick={() => setFacet('onlyInStock', !facets.onlyInStock)}>Διαθέσιμα</QuickFilter>
            <QuickFilter active={facets.sortBy === 'created_at'} onClick={() => setFacet('sortBy', facets.sortBy === 'created_at' ? 'sku' : 'created_at')}>Νεότερα πρώτα</QuickFilter>
            {catalogIndex.availableFinishes.map((finish) => (
                <QuickFilter key={finish} active={facets.finish === finish} onClick={() => setFacet('finish', facets.finish === finish ? null : finish)}>
                    <VariantDot metal={finish} size={15} />{FINISH_CODES[finish] ?? finish}
                </QuickFilter>
            ))}
            {facets.stone !== null && <ActiveChip label={stoneName(facets.stone)} onClear={() => setFacet('stone', null)} />}
            {facets.stoneMode !== 'All' && <ActiveChip label={facets.stoneMode === 'with' ? 'Με πέτρες' : 'Χωρίς πέτρες'} onClear={() => setFacet('stoneMode', 'All')} />}
            {facets.productionType !== 'All' && <ActiveChip label={facets.productionType === ProductionType.InHouse ? 'Εγχώρια' : 'Εισαγόμενα'} onClear={() => setFacet('productionType', 'All')} />}
            {facets.collection !== 'All' && <ActiveChip label={collectionOptions.find((c) => c.id === String(facets.collection))?.name || 'Συλλογή'} onClear={() => setFacet('collection', 'All')} />}
            {facets.theme !== 'all' && <ActiveChip label={productThemeLabel(facets.theme as ProductTheme)} onClear={() => setFacet('theme', 'all')} />}
        </>
    );

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <div className="flex min-h-0 flex-1">
            <SellerProductGrid
                products={filteredProducts}
                allProducts={all}
                resetKey={resetKey}
                query={query}
                dense={dense}
                header={({ folded }) => (
                    <CatalogHeader
                        title="Κατάλογος"
                        count={filteredProducts.length}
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
            />

            {showFilters && (
                <FilterSheet resultCount={filteredProducts.length} activeCount={activeCount} onClear={clearAll} onClose={closeFilters}>
                            <FilterSection title="Ταξινόμηση">
                                <button type="button" onClick={() => setFacet('sortBy', 'sku')} className={optionClass(facets.sortBy === 'sku')}>Κωδικός</button>
                                <button type="button" onClick={() => setFacet('sortBy', 'created_at')} className={optionClass(facets.sortBy === 'created_at')}>Νεότερα</button>
                            </FilterSection>

                            <FilterToggle title="Μόνο διαθέσιμα" hint="Κωδικοί με απόθεμα" checked={facets.onlyInStock} onChange={(v) => setFacet('onlyInStock', v)} />

                            {catalogIndex.availableFinishes.length > 0 && (
                                <FilterSection title="Μέταλλο">
                                    {catalogIndex.availableFinishes.map((f) => (
                                        <button key={f} type="button" aria-pressed={facets.finish === f} onClick={() => setFacet('finish', facets.finish === f ? null : f)} className={optionClass(facets.finish === f)}>
                                            <VariantDot metal={f} size={15} />{FINISH_CODES[f] ?? f}
                                        </button>
                                    ))}
                                </FilterSection>
                            )}

                            <FilterSection title="Πέτρα">
                                {(['All', 'with', 'without'] as const).map((mode) => (
                                    <button key={mode} type="button" onClick={() => setFacet('stoneMode', mode)} className={optionClass(facets.stoneMode === mode)}>
                                        {mode === 'All' ? 'Όλα' : mode === 'with' ? 'Με πέτρες' : 'Χωρίς πέτρες'}
                                    </button>
                                ))}
                            </FilterSection>

                            {catalogIndex.availableStones.length > 0 && (
                                <FilterSection title="Συγκεκριμένη πέτρα">
                                    {catalogIndex.availableStones.map((s) => (
                                        <button
                                            key={s.code}
                                            type="button"
                                            onClick={() => setFacet('stone', facets.stone === s.code ? null : s.code)}
                                            className={optionClass(facets.stone === s.code)}
                                        >
                                            <VariantDot stone={s.code} size={13} />{s.name}
                                        </button>
                                    ))}
                                </FilterSection>
                            )}

                            <FilterSection title="Θέμα">
                                <button type="button" onClick={() => setFacet('theme', 'all')} className={optionClass(facets.theme === 'all')}>Όλα</button>
                                {PRODUCT_THEMES.map((theme) => <button key={theme.id} type="button" onClick={() => setFacet('theme', theme.id)} className={optionClass(facets.theme === theme.id)}>{theme.label}</button>)}
                            </FilterSection>
                            <FilterSection title="Τύπος παραγωγής">
                                {(['All', ProductionType.InHouse, ProductionType.Imported] as const).map((pt) => (
                                    <button key={pt} type="button" onClick={() => setFacet('productionType', pt)} className={optionClass(facets.productionType === pt)}>
                                        {pt === 'All' ? 'Όλα' : pt === ProductionType.InHouse ? 'Εγχώρια' : 'Εισαγόμενα'}
                                    </button>
                                ))}
                            </FilterSection>

                            {collectionOptions.length > 0 && (
                                <FilterSection title="Συλλογή">
                                    <button type="button" onClick={() => setFacet('collection', 'All')} className={optionClass(facets.collection === 'All')}>Όλες</button>
                                    {collectionOptions.filter(option => !option.id.startsWith('none')).map((col) => (
                                        <button key={col.id} type="button" onClick={() => setFacet('collection', col.id)} className={optionClass(String(facets.collection) === col.id)}>
                                            {col.name}
                                        </button>
                                    ))}
                                    <UnassignedCollectionSelect options={collectionOptions} value={facets.collection} onChange={value => setFacet('collection', value)} allValue="All" />
                                </FilterSection>
                            )}
                </FilterSheet>
            )}
            </div>

            {scanned && <SellerProductView {...scanned} products={all} onSelectProduct={(product, variantIndex) => setScanned({ product, variantIndex })} onClose={() => setScanned(null)} />}

            {showScanner && <BarcodeScanner onScan={handleScan} onClose={() => setShowScanner(false)} />}
        </div>
    );
}
