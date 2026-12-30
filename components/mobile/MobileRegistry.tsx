import SkuSearchHint from '../SkuSearchHint';
import { matchingTraitSuffixes, parseSkuTraits } from '../../utils/skuTraits';
import { ThemeFilter, ComponentFamilyFilter, ComponentFamilyBadge } from '../catalog/ProductClassificationFilters';
import { isStoneResource } from '../../features/resources/stoneFamilies';
import UnassignedCollectionSelect from '../catalog/UnassignedCollectionSelect';
import { getProductCollectionOptions } from '../../utils/productCollectionScopes';
import { formatCount, formatNumber } from '../../utils/numberFormat';

import { splitRegistryStones } from '../../features/products/stoneGroups';
import React, { Suspense, useState, useMemo, useEffect, useDeferredValue } from 'react';
import { createPortal } from 'react-dom';
import { lazyWithChunkRecovery } from '../../lib/chunkLoadRecovery';
import { Product, Gender, Mold } from '../../types';
import {
    Check,
    ChevronLeft,
    ChevronRight,
    Database,
    Factory,
    ImageIcon,
    Plus,
    ScanBarcode,
    SearchX,
    ShoppingBag,
    SlidersHorizontal,
} from 'lucide-react';
import { formatCurrency, findProductByScannedCode } from '../../utils/pricingEngine';
import { useUI } from '../UIProvider';
import BarcodeScanner from '../BarcodeScanner';
import SkuColorizedText from '../SkuColorizedText';
import { useMaterials } from '../../hooks/api/useMaterials';
import { useCollections } from '../../hooks/api/useCollections';
import MobileScreenHeader from './MobileScreenHeader';
import MobileSheet from './MobileSheet';
import {
    buildSearchableProducts,
    filterRegistryProducts,
    getAvailableRegistryStones,
    getGroupedProductCategories,
    getStoneChipStyle,
    RegistrySortSelect,
    type RegistrySortMode,
} from '../../features/products';
import EmptyState from '../ui/EmptyState';
import IliosLoader from '../ui/IliosLoader';
import { Button, FilterChip, SearchField, SegmentedControl } from '../ui/kit';
import ImageZoomButton from '../products/ImageZoomButton';
import LinkedProductsBadge from '../products/LinkedProductsBadge';
import { useProductQuickViews } from '../products/useProductQuickViews';
import { productToFanItem } from '../products/productFanItems';
import { getLinkedSkus, useProductLinkIndex } from '../../features/products/productLinks';

interface Props {
  products: Product[];
  /** Needed to add a product; without it the button is left out. */
  molds?: Mold[];
  onProductSelect: (product: Product, variantSuffix?: string) => void;
}

const NewProduct = lazyWithChunkRecovery(() => import('../NewProduct'));

const FilterGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <section className="space-y-3 border-b border-slate-100 py-5 first:pt-0 last:border-b-0 last:pb-0">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {children}
    </section>
);

const genderFilters: { label: string; value: 'All' | Gender }[] = [
    { label: 'Όλα', value: 'All' },
    { label: 'Ανδρικά', value: Gender.Men },
    { label: 'Γυναικεία', value: Gender.Women },
    { label: 'Unisex', value: Gender.Unisex },
];

const platingFilters = [
    { label: 'Όλα', value: 'all' },
    { label: 'Λουστρέ', value: 'lustre' },
    { label: 'Πατίνα', value: 'patina' },
    { label: 'Επίχρυσο', value: 'gold' },
    { label: 'Επιπλατινωμένο', value: 'platinum' },
];

const stoneFilters = [
    { label: 'Όλα', value: 'all' },
    { label: 'Με Πέτρες', value: 'with' },
    { label: 'Χωρίς Πέτρες', value: 'without' },
];

const RegistryCard: React.FC<{
    product: Product;
    onClick: () => void;
    linkedSkus?: string[];
    onOpenLinks?: (product: Product, anchor: HTMLElement) => void;
    onZoom?: (product: Product) => void;
    search?: string;
}> = ({ product, onClick, linkedSkus, onOpenLinks, onZoom, search }) => {
    const [variantIndex, setVariantIndex] = useState(0);

    const variants = useMemo(() => {
        if (!product.variants || product.variants.length === 0) return [];
        return [...product.variants].sort((a, b) => {
            const priority = (s: string) => {
                if (s === '') return 0;
                if (s === 'P') return 1;
                if (s === 'D') return 2;
                if (s === 'X') return 3;
                if (s === 'H') return 4;
                return 5;
            };
            return priority(a.suffix) - priority(b.suffix);
        });
    }, [product.variants]);

    // A search for XLR shows the card in its XLR, not in its first variant.
    const [shownFor, setShownFor] = useState<string | undefined>(undefined);
    if (search !== shownFor) {
        setShownFor(search);
        const traits = parseSkuTraits(search);
        const fitting = traits && matchingTraitSuffixes(traits, product);
        if (fitting) setVariantIndex(Math.max(0, variants.findIndex((variant) => fitting.includes(variant.suffix))));
        else if (parseSkuTraits(shownFor)) setVariantIndex(0);
    }

    const hasVariants = variants.length > 0;
    const currentVariant = hasVariants ? variants[variantIndex] : null;

    const displaySku = currentVariant ? `${product.sku}${currentVariant.suffix}` : product.sku;
    const displayPrice = currentVariant ? (currentVariant.selling_price || 0) : (product.selling_price || 0);
    const displayLabel = currentVariant ? (currentVariant.description || currentVariant.suffix) : product.category;

    const totalStock = (product.available_qty ?? product.stock_qty ?? 0)
        + (product.variants?.reduce((sum, v) => sum + (v.available_qty ?? v.stock_qty ?? 0), 0) || 0);

    const nextVariant = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (hasVariants) setVariantIndex((prev) => (prev + 1) % variants.length);
    };

    const prevVariant = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (hasVariants) setVariantIndex((prev) => (prev - 1 + variants.length) % variants.length);
    };

    return (
        <div
            onClick={onClick}
            className="flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white active:bg-slate-50"
        >
            <div className="relative aspect-square shrink-0 overflow-hidden border-b border-slate-100 bg-white">
                {product.image_url ? (
                    <img src={product.image_url} className="h-full w-full object-cover" alt={displaySku} loading="lazy" decoding="async" />
                ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-slate-50 text-xs text-slate-500">
                        <ImageIcon size={26} strokeWidth={1.5} className="text-slate-400" aria-hidden />
                        Χωρίς φωτογραφία
                    </div>
                )}
                {linkedSkus && linkedSkus.length > 0 && onOpenLinks && (
                    <LinkedProductsBadge className="absolute left-2 top-2" linkedSkus={linkedSkus} onOpen={(anchor) => onOpenLinks(product, anchor)} />
                )}
                {product.image_url && onZoom && (
                    <ImageZoomButton alwaysVisible className="absolute bottom-2 right-2" onZoom={() => onZoom(product)} />
                )}
            </div>

            <div className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
                <h3 className="text-base leading-tight">
                    <button type="button" onClick={(event) => { event.stopPropagation(); onClick(); }} className="break-all text-left">
                        <SkuColorizedText sku={displaySku} gender={product.gender} masterClassName="text-slate-900" />
                    </button>
                </h3>
                <p className="mt-0.5 truncate text-xs text-slate-500">{displayLabel}</p>
                {product.is_component ? <div className="mt-1.5"><ComponentFamilyBadge product={product} /></div> : null}
                <p className="mt-0.5 truncate text-xs tabular-nums text-slate-500">
                    {formatNumber(product.weight_g)}g
                    {totalStock > 0 ? <span className="font-medium text-emerald-700"> · {formatNumber(totalStock)} σε απόθεμα</span> : null}
                </p>
                <div className="mt-auto pt-2 text-base font-semibold tabular-nums text-slate-900">
                    {displayPrice > 0 ? formatCurrency(displayPrice) : <span className="text-sm text-amber-700">Χωρίς τιμή</span>}
                </div>
            </div>

            {hasVariants && variants.length > 1 && (
                <div role="group" aria-label="Παραλλαγή" className="flex items-center justify-between border-t border-slate-100 text-slate-600" onClick={e => e.stopPropagation()}>
                    <button type="button" aria-label="Προηγούμενη παραλλαγή" onClick={prevVariant} className="grid h-11 w-12 place-items-center active:bg-slate-100">
                        <ChevronLeft size={18} aria-hidden />
                    </button>
                    <span className="text-xs font-medium tabular-nums">{formatNumber(variantIndex + 1)}/{formatNumber(variants.length)}</span>
                    <button type="button" aria-label="Επόμενη παραλλαγή" onClick={nextVariant} className="grid h-11 w-12 place-items-center active:bg-slate-100">
                        <ChevronRight size={18} aria-hidden />
                    </button>
                </div>
            )}
        </div>
    );
};

function countActiveRegistryFilters(params: {
    showStxOnly: boolean;
    filterCategory: string;
    filterGender: 'All' | Gender;
    subFilters: { stone: string; plating: string; productionType: string; collection: string; theme: string; componentFamily: string };
}) {
    const { showStxOnly, filterCategory, filterGender, subFilters } = params;
    let n = 0;
    if (filterCategory !== 'All') n++;
    if (!showStxOnly && filterGender !== 'All') n++;
    if (subFilters.stone !== 'all') n++;
    if (subFilters.plating !== 'all') n++;
    if (!showStxOnly && subFilters.productionType !== 'all') n++;
    if (!showStxOnly && subFilters.collection !== 'all') n++;
    if (!showStxOnly && subFilters.theme !== 'all') n++;
    if (showStxOnly && subFilters.componentFamily !== 'all') n++;
    return n;
}

export default function MobileRegistry({ products, molds, onProductSelect }: Props) {
    const { data: materials } = useMaterials();
    const { data: collections } = useCollections();
    const collectionOptions = useMemo(() => getProductCollectionOptions(products || [], collections || []), [products, collections]);
    const linkIndex = useProductLinkIndex(products);
    const productsBySku = useMemo(() => new Map(products.map((product) => [product.sku, product])), [products]);
    const quickViews = useProductQuickViews<Product>({
        index: linkIndex,
        productsBySku,
        toFanItem: productToFanItem,
        onOpenProduct: (product) => onProductSelect(product),
    });

    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search.trim());
    const [filterCategory, setFilterCategory] = useState<string>('All');
    const [isCreating, setIsCreating] = useState(false);
    const [showScanner, setShowScanner] = useState(false);

    const [showFilterSheet, setShowFilterSheet] = useState(false);
    const [showStxOnly, setShowStxOnly] = useState(false);
    const [filterGender, setFilterGender] = useState<'All' | Gender>('All');
    const [subFilters, setSubFilters] = useState({
        stone: 'all',
        plating: 'all',
        productionType: 'all',
        collection: 'all', theme: 'all', componentFamily: 'all',
    });
    const [sortBy, setSortBy] = useState<RegistrySortMode>('sku_asc');

    const [displayLimit, setDisplayLimit] = useState(50);

    const { showToast } = useUI();

    useEffect(() => {
        setDisplayLimit(50);
    }, [deferredSearch, filterCategory, filterGender, subFilters, showStxOnly, sortBy]);

    const baseProducts = useMemo(() => {
        return products.filter((p) => (showStxOnly ? p.is_component : !p.is_component));
    }, [products, showStxOnly]);

    const stoneMaterialIds = useMemo(() => {
        if (!materials) return new Set<string>();
        return new Set(materials.filter((m) => isStoneResource(m)).map((m) => m.id));
    }, [materials]);

    const searchableProducts = useMemo(() => {
        return buildSearchableProducts(baseProducts, stoneMaterialIds, collections || []);
    }, [baseProducts, stoneMaterialIds, collections]);

    const groupedCategories = useMemo(() => getGroupedProductCategories(baseProducts), [baseProducts]);

    const availableStones = useMemo(() => {
        return getAvailableRegistryStones(searchableProducts, filterGender);
    }, [searchableProducts, filterGender]);

    const filteredProducts = useMemo(() => {
        if (!materials) return [];
        return filterRegistryProducts(searchableProducts, {
            category: filterCategory,
            gender: filterGender,
            searchTerm: deferredSearch,
            stone: subFilters.stone,
            plating: subFilters.plating,
            productionType: subFilters.productionType,
            collection: subFilters.collection,
            theme: showStxOnly ? 'all' : subFilters.theme,
            componentFamily: showStxOnly ? subFilters.componentFamily : 'all',
            sortBy,
        });
    }, [searchableProducts, materials, deferredSearch, filterCategory, filterGender, subFilters, sortBy]);

    const displayedProducts = filteredProducts.slice(0, displayLimit);

    const activeFilterCount = countActiveRegistryFilters({
        showStxOnly,
        filterCategory,
        filterGender,
        subFilters,
    });

    const quickCategoryLabels = useMemo(() => {
        return ['All', ...groupedCategories.parents] as const;
    }, [groupedCategories.parents]);

    const handleScan = (code: string) => {
        const match = findProductByScannedCode(code, products);
        if (match) {
            onProductSelect(match.product, match.variant?.suffix);
            setShowScanner(false);
            showToast(`Βρέθηκε: ${match.product.sku}${match.variant?.suffix || ''}`, 'success');
        } else {
            showToast(`Ο κωδικός ${code} δεν βρέθηκε.`, 'error');
        }
    };

    const loadMore = () => {
        setDisplayLimit((prev) => prev + 50);
    };

    const resetAllFilters = () => {
        setFilterGender('All');
        setFilterCategory('All');
        setSubFilters({ stone: 'all', plating: 'all', productionType: 'all', collection: 'all', theme: 'all', componentFamily: 'all' });
    };

    const stoneQuickActive =
        subFilters.stone !== 'all' && subFilters.stone !== 'with' && subFilters.stone !== 'without'
            ? '_specific_'
            : subFilters.stone;

    if (!materials) {
        return <IliosLoader shape="cards" withHeader variant="section" detail="Μητρώο" />;
    }

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <MobileScreenHeader
                icon={Database}
                title="Μητρώο"
                subtitle={formatCount(filteredProducts.length, 'κωδικός', 'κωδικοί')}
                right={
                    <>
                        <Button icon={ScanBarcode} className="h-11" onClick={() => setShowScanner(true)} aria-label="Σάρωση barcode">
                            <span className="max-sm:hidden">Σάρωση</span>
                        </Button>
                        {molds && <Button variant="primary" icon={Plus} className="h-11" onClick={() => setIsCreating(true)} aria-label="Νέο προϊόν">Νέο</Button>}
                    </>
                }
            />

            {isCreating && molds && createPortal(
                <div role="dialog" aria-modal="true" aria-label="Νέο Προϊόν" className="fixed inset-0 z-90 bg-white pb-[env(safe-area-inset-bottom,0px)] pt-[env(safe-area-inset-top,0px)]">
                    <Suspense fallback={<IliosLoader variant="section" detail="Νέο Προϊόν" />}>
                        <NewProduct fullScreen products={products} materials={materials} molds={molds} onCancel={() => setIsCreating(false)} />
                    </Suspense>
                </div>,
                document.body,
            )}

            <div className="shrink-0 space-y-2 border-b border-slate-200 bg-white px-4 py-3">
                <div className="flex gap-2">
                    <SearchField
                        size="lg"
                        className="flex-1"
                        label="Αναζήτηση κωδικού"
                        placeholder={showStxOnly ? 'Κωδικός STX, κατηγορία…' : 'Κωδικός, είδος, XLR…'}
                        value={search}
                        onChange={setSearch}
                    />
                    <button
                        type="button"
                        onClick={() => setShowFilterSheet(true)}
                        aria-label={activeFilterCount > 0 ? `Φίλτρα, ${formatCount(activeFilterCount, 'ενεργό', 'ενεργά')}` : 'Φίλτρα'}
                        className={`inline-flex h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${activeFilterCount > 0 ? 'border-laurel-500 bg-laurel-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600'}`}
                    >
                        <SlidersHorizontal size={18} aria-hidden />
                        {activeFilterCount > 0 && <span className="tabular-nums">{formatNumber(activeFilterCount)}</span>}
                    </button>
                </div>
                <SkuSearchHint query={search} onChange={setSearch} />
                <div className="flex items-center gap-2">
                    <SegmentedControl<'products' | 'stx'>
                        label="Είδος κωδικών"
                        className="[&>button]:h-9!"
                        value={showStxOnly ? 'stx' : 'products'}
                        options={[{ value: 'products', label: 'Προϊόντα' }, { value: 'stx', label: 'Εξαρτήματα' }]}
                        onChange={(value) => {
                            if ((value === 'stx') === showStxOnly) return;
                            setShowStxOnly(value === 'stx');
                            setFilterCategory('All');
                        }}
                    />
                    <RegistrySortSelect value={sortBy} onChange={setSortBy} compact className="flex-1" />
                </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
                <div role="group" aria-label="Κατηγορία" className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3">
                    {quickCategoryLabels.map((cat) => (
                        <FilterChip key={cat} className="h-11" active={filterCategory === cat} onClick={() => setFilterCategory(cat)}>
                            {cat === 'All' ? 'Όλα' : cat}
                        </FilterChip>
                    ))}
                </div>

                <div className="grid grid-cols-2 gap-3 px-4 pb-4 sm:grid-cols-3">
                    {displayedProducts.map((p) => (
                        <RegistryCard
                            key={p.sku}
                            product={p}
                            search={deferredSearch}
                            onClick={() => onProductSelect(p)}
                            linkedSkus={linkIndex.bySku.has(p.sku) ? getLinkedSkus(p.sku, linkIndex) : undefined}
                            onOpenLinks={(product, anchor) => quickViews.openLinks(product.sku, anchor)}
                            onZoom={(product) => quickViews.zoomProduct(product.sku, product.image_url, product.category)}
                        />
                    ))}
                </div>

                {displayedProducts.length < filteredProducts.length && (
                    <div className="px-4 pb-4">
                        <Button size="lg" className="w-full" onClick={loadMore}>
                            Περισσότερα ({formatNumber(filteredProducts.length - displayedProducts.length)})
                        </Button>
                    </div>
                )}

                {filteredProducts.length === 0 && (
                    <EmptyState
                        icon={SearchX}
                        variant="plain"
                        title="Δεν βρέθηκαν προϊόντα."
                        hint={search || activeFilterCount > 0 ? 'Δοκιμάστε άλλη αναζήτηση ή λιγότερα φίλτρα.' : undefined}
                        action={search || activeFilterCount > 0 ? <Button className="h-11" onClick={() => { setSearch(''); resetAllFilters(); }}>Καθαρισμός αναζήτησης και φίλτρων</Button> : undefined}
                    />
                )}
            </div>

            {quickViews.element}

            {showScanner && (
                <BarcodeScanner
                    products={products}
                    onScan={handleScan}
                    onClose={() => setShowScanner(false)}
                />
            )}

            {showFilterSheet && (
                <MobileSheet
                    icon={SlidersHorizontal}
                    title="Φίλτρα"
                    description={activeFilterCount > 0 ? formatCount(activeFilterCount, 'ενεργό φίλτρο', 'ενεργά φίλτρα') : 'Κανένα ενεργό φίλτρο'}
                    onClose={() => setShowFilterSheet(false)}
                    tall
                    footer={
                        <>
                            <Button variant="quiet" size="lg" onClick={resetAllFilters} disabled={activeFilterCount === 0}>Καθαρισμός</Button>
                            <Button variant="primary" size="lg" className="flex-1" onClick={() => setShowFilterSheet(false)}>
                                Εμφάνιση {formatCount(filteredProducts.length, 'κωδικού', 'κωδικών')}
                            </Button>
                        </>
                    }
                >
                    {!showStxOnly && (
                        <FilterGroup title="Φύλο / Είδος">
                            <div className="flex flex-wrap gap-2">
                                {genderFilters.map((f) => (
                                    <FilterChip key={f.value} className="h-11" active={filterGender === f.value} onClick={() => setFilterGender(f.value)}>{f.label}</FilterChip>
                                ))}
                            </div>
                        </FilterGroup>
                    )}

                    {!showStxOnly && (
                        <FilterGroup title="Τύπος παραγωγής">
                            <div className="flex flex-wrap gap-2">
                                {[
                                    { label: 'Όλα', value: 'all', icon: undefined },
                                    { label: 'Ιδιοπαραγωγή', value: 'InHouse', icon: Factory },
                                    { label: 'Εισαγωγή', value: 'Imported', icon: ShoppingBag },
                                ].map((f) => (
                                    <FilterChip key={f.value} className="h-11" icon={f.icon} active={subFilters.productionType === f.value} onClick={() => setSubFilters((p) => ({ ...p, productionType: f.value }))}>{f.label}</FilterChip>
                                ))}
                            </div>
                        </FilterGroup>
                    )}

                    <FilterGroup title="Κατηγορία">
                        <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 p-1">
                            {[
                                { value: 'All', label: 'Όλες οι κατηγορίες', child: false },
                                ...groupedCategories.parents.flatMap((parent) => [
                                    { value: parent, label: parent, child: false },
                                    ...Array.from((groupedCategories.children.get(parent) || new Set<string>()) as Set<string>)
                                        .map((child) => ({ value: child, label: child.replace(parent, '').trim() || child, child: true })),
                                ]),
                            ].map((option) => {
                                const active = filterCategory === option.value;
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => setFilterCategory(option.value)}
                                        className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg py-2 pr-3 text-left text-sm ${option.child ? 'pl-7' : 'pl-3 font-medium'} ${active ? 'bg-laurel-50 font-semibold text-slate-900' : option.child ? 'text-slate-600 active:bg-slate-50' : 'text-slate-800 active:bg-slate-50'}`}
                                    >
                                        {option.label}
                                        {active && <Check size={16} className="shrink-0 text-laurel-600" aria-hidden />}
                                    </button>
                                );
                            })}
                        </div>
                    </FilterGroup>

                    {/* The select carries its own label. */}
                    <section className="border-b border-slate-100 py-5 [&_select]:h-12">
                        {showStxOnly
                            ? <ComponentFamilyFilter value={subFilters.componentFamily} onChange={value => setSubFilters(previous => ({ ...previous, componentFamily: value }))} />
                            : <ThemeFilter value={subFilters.theme} onChange={value => setSubFilters(previous => ({ ...previous, theme: value }))} />}
                    </section>

                    <FilterGroup title="Πέτρες">
                        <div className="flex flex-wrap gap-2">
                            {stoneFilters.map((f) => (
                                <FilterChip key={f.value} className="h-11" active={stoneQuickActive === f.value} onClick={() => setSubFilters((p) => ({ ...p, stone: f.value }))}>{f.label}</FilterChip>
                            ))}
                        </div>
                        {splitRegistryStones(availableStones).map(({ label, stones }) => (
                            <div key={label ?? 'plain'} className="flex flex-wrap items-center gap-2">
                                {label && <span className="w-full text-xs text-slate-500">{label}</span>}
                                {stones.map((s) => {
                                    const isActive = subFilters.stone === s.id;
                                    return (
                                        <FilterChip key={s.id} className="h-11" count={s.count} active={isActive} onClick={() => setSubFilters((p) => ({ ...p, stone: isActive ? 'all' : s.id }))}>
                                            {/* The dot is the stone's own colour. */}
                                            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${getStoneChipStyle(s.id).dot}`} aria-hidden />
                                            {s.name}
                                        </FilterChip>
                                    );
                                })}
                            </div>
                        ))}
                    </FilterGroup>

                    <FilterGroup title="Φινίρισμα">
                        <div className="flex flex-wrap gap-2">
                            {platingFilters.map((f) => (
                                <FilterChip key={f.value} className="h-11" active={subFilters.plating === f.value} onClick={() => setSubFilters((p) => ({ ...p, plating: f.value }))}>{f.label}</FilterChip>
                            ))}
                        </div>
                    </FilterGroup>

                    {!showStxOnly && collectionOptions.length > 0 && (
                        <FilterGroup title="Συλλογή">
                            <div className="flex flex-wrap gap-2 [&_select]:h-12">
                                <FilterChip className="h-11" active={subFilters.collection === 'all'} onClick={() => setSubFilters((p) => ({ ...p, collection: 'all' }))}>Όλες</FilterChip>
                                {collectionOptions.filter(option => !option.id.startsWith('none')).map((col) => (
                                    <FilterChip key={col.id} className="h-11" active={subFilters.collection === String(col.id)} onClick={() => setSubFilters((p) => ({ ...p, collection: String(col.id) }))}>{col.name}</FilterChip>
                                ))}
                                <UnassignedCollectionSelect options={collectionOptions} value={subFilters.collection} onChange={value => setSubFilters(previous => ({ ...previous, collection: value }))} />
                            </div>
                        </FilterGroup>
                    )}
                </MobileSheet>
            )}
        </div>
    );
}
