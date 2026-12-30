import ProductPhoto from './products/ProductPhoto';
import SkuSearchHint from './SkuSearchHint';
import { matchingTraitSuffixes, parseSkuTraits } from '../utils/skuTraits';
import { wholesaleLock } from '../utils/wholesaleLocks';
import { WholesaleLockMark } from './ProductDetails/WholesaleLocks';
import { useOpenRequest } from '../features/navigation/openRequest';
import { ThemeFilter, ComponentFamilyFilter, ComponentFamilyBadge } from './catalog/ProductClassificationFilters';
import { isStoneResource } from '../features/resources/stoneFamilies';
import { productThemeLabel } from '../features/products/productThemes';
import { componentFamilyLabel, type ComponentFamily } from '../features/resources/componentFamilies';
import UnassignedCollectionSelect from './catalog/UnassignedCollectionSelect';
import { getProductCollectionOptions } from '../utils/productCollectionScopes';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { getActiveMethodName } from '../utils/pricingRules';
import { formatCount, formatDecimal, formatNumber } from '../utils/numberFormat';

import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { Product, ProductVariant, GlobalSettings, Collection, Material, Mold, Gender, PlatingType, ProductionType } from '../types';
import { splitRegistryStones } from '../features/products/stoneGroups';
import { Check, Database, ImageIcon, Edit3, Tag, Puzzle, X, LayoutGrid, List, Printer, Factory, ShoppingBag, ChevronLeft, ChevronRight, Plus, ScanLine, SlidersHorizontal, Wand2 } from 'lucide-react';
import ProductDetails from './ProductDetails';
import NewProduct from './NewProduct';
import BarcodeScanner from './BarcodeScanner';
import SkuColorizedText from './SkuColorizedText';
import ProductCard from './ProductRegistry/ProductCard';
import { useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { invalidateProductsAndCatalog } from '../lib/queryInvalidation';
import { calculateProductCost, getPrevalentVariant, formatCurrency, findProductByScannedCode, estimateVariantCost } from '../utils/pricingEngine';
import { useUI } from './UIProvider';
import { useCollections } from '../hooks/api/useCollections';
import { useMaterials } from '../hooks/api/useMaterials';
import { useMolds } from '../hooks/api/useMolds';
import { useProducts } from '../hooks/api/useProducts';
import { useSettings } from '../hooks/api/useSettings';
import { productsRepository } from '../features/products';
import { PrintLabelItem } from '../features/printing';
import { resolveSellingPriceManualOverride } from '../utils/bulkPricingPreview';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import { resolveInvoiceTotalWeight, type InvoiceTotalWeightResult } from '../utils/invoiceTotalWeight';
import {
    buildPrintableSkuMap,
    buildRegistryTableVariants,
    buildSearchableProducts,
    filterRegistryProducts,
    getAvailableRegistryStones,
    getGroupedProductCategories,
    getStoneChipStyle,
    RegistrySortSelect,
    SKIP_CASTING_LABEL,
    formatRegistryWeight,
    type RegistrySortMode,
} from '../features/products';
import EmptyState from './ui/EmptyState';
import IliosLoader from './ui/IliosLoader';
import { HoverTooltip } from './ui/HoverTooltip';
import { Button, DIALOG, DialogFooter, DialogHeader, DRAWER, FilterChip, IconButton, INPUT, OVERLAY, SearchField, SegmentedControl, TABLE_HEAD } from './ui/kit';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import ImageZoomButton from './products/ImageZoomButton';
import LinkedProductsBadge from './products/LinkedProductsBadge';
import { useProductQuickViews } from './products/useProductQuickViews';
import { productToFanItem } from './products/productFanItems';
import { getLinkedSkus, useProductLinkIndex } from '../features/products/productLinks';
import { consumeRegistrySku } from '../utils/registryHandoff';

interface Props {
    setPrintItems?: (items: PrintLabelItem[]) => void;
}

interface TableVariant {
    masterSku: string;
    variantSku: string;
    product: Product;
    variant: ProductVariant | null;
    label: string;
    price: number;
    cost: number;
    costBreakdown: any;
    suggestedPrice: number;
    weight: number;
    invoiceWeight: InvoiceTotalWeightResult;
    image: string | null;
}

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
    { label: 'Χωρίς Πέτρες', value: 'without' }
];

const getPaginationRange = (current: number, total: number) => {
    const range: (number | string)[] = [];
    const delta = 2;

    for (let i = 0; i < total; i++) {
        if (
            i === 0 ||
            i === total - 1 ||
            (i >= current - delta && i <= current + delta)
        ) {
            range.push(i);
        } else if (
            (i === current - delta - 1 && i > 0) ||
            (i === current + delta + 1 && i < total - 1)
        ) {
            range.push('...');
        }
    }
    return range.filter((item, pos, self) => item !== '...' || self[pos - 1] !== '...');
};

/** One group of the filter drawer. */
const FilterGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <section className="space-y-3 border-b border-slate-100 py-5 first:pt-0 last:border-b-0 last:pb-0">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {children}
    </section>
);

/** Same columns for the list header and every row. Weight, cost and margin join from `md`. */
const TABLE_GRID = 'grid grid-cols-[2.25rem_3.5rem_minmax(0,1fr)_9rem] items-center gap-3 px-3 md:grid-cols-[2.25rem_3.5rem_minmax(0,1fr)_7.5rem_6rem_5.5rem_10rem]';

const COST_LINES: { label: string; value: (breakdown: any) => number; always?: boolean }[] = [
    { label: 'Μέταλλο', value: (b) => b.silver, always: true },
    { label: 'Χυτήριο', value: (b) => b.details.casting_cost },
    { label: 'Τεχνίτης', value: (b) => b.details.technician_cost },
    { label: 'Επιμετάλλωση', value: (b) => b.details.plating_cost },
    { label: 'Πέτρες / Υλικά', value: (b) => b.materials },
    { label: 'Καρφωτικά', value: (b) => b.details.setter_cost },
    { label: 'Φασόν / STX', value: (b) => (b.details.subcontract_cost || 0) + (b.details.components || 0) },
];

const CostBreakdownTip: React.FC<{ breakdown: any; total: number }> = ({ breakdown, total }) => (
    <span className="block w-48 text-left">
        <span className="mb-2 block text-slate-300">Ανάλυση κόστους</span>
        {COST_LINES.map(({ label, value, always }) => {
            const amount = value(breakdown);
            if (!always && !(amount > 0)) return null;
            return (
                <span key={label} className="flex justify-between gap-4 py-0.5 font-normal">
                    <span className="text-slate-300">{label}</span>
                    <span className="tabular-nums">{formatCurrency(amount)}</span>
                </span>
            );
        })}
        <span className="mt-1.5 flex justify-between gap-4 border-t border-white/20 pt-1.5">
            <span>Σύνολο</span>
            <span className="tabular-nums">{formatCurrency(total)}</span>
        </span>
    </span>
);

const Pager: React.FC<{ page: number; totalPages: number; onPageChange: (page: number) => void }> = ({ page, totalPages, onPageChange }) => (
    <nav aria-label="Σελίδες" className="flex items-center gap-0.5">
        <IconButton icon={ChevronLeft} size="sm" label="Προηγούμενη σελίδα" onClick={() => onPageChange(Math.max(0, page - 1))} disabled={page === 0} />
        {/* Small screens: compact "3 / 38" indicator instead of the number strip. */}
        <span className="px-2 text-xs font-medium tabular-nums text-slate-700 lg:hidden">
            {formatNumber(page + 1)} / {formatNumber(totalPages)}
        </span>
        <div className="hidden items-center gap-0.5 lg:flex">
            {getPaginationRange(page, totalPages).map((val, idx) => (
                val === '...' ? (
                    <span key={`sep-${idx}`} className="select-none px-1 text-xs text-slate-400">…</span>
                ) : (
                    <button
                        type="button"
                        key={val}
                        onClick={() => onPageChange(val as number)}
                        aria-current={val === page ? 'page' : undefined}
                        className={`h-8 min-w-8 rounded-lg px-2 text-xs font-semibold tabular-nums transition-colors ${val === page ? 'bg-laurel-600 text-white' : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'}`}
                    >
                        {formatNumber((val as number) + 1)}
                    </button>
                )
            ))}
        </div>
        <IconButton icon={ChevronRight} size="sm" label="Επόμενη σελίδα" onClick={() => onPageChange(Math.min(totalPages - 1, page + 1))} disabled={page >= totalPages - 1} />
    </nav>
);

export default function ProductRegistry({ setPrintItems }: Props) {
    const queryClient = useQueryClient();
    const { showToast } = useUI();
    const { data: products, isLoading: loadingProducts } = useProducts();
    const { data: materials, isLoading: loadingMaterials } = useMaterials();
    const { data: molds, isLoading: loadingMolds } = useMolds();
    const { data: settings, isLoading: loadingSettings } = useSettings();
    const { data: collections, isLoading: loadingCollections } = useCollections();
    const collectionOptions = useMemo(() => getProductCollectionOptions(products || [], collections || []), [products, collections]);

    const [handoffSku] = useState(() => consumeRegistrySku());
    const [searchTerm, setSearchTerm] = useState(handoffSku ?? '');

    const [filterCategory, setFilterCategory] = useState<string>('All');
    const [filterGender, setFilterGender] = useState<'All' | Gender>('All');

    const [subFilters, setSubFilters] = useState({
        stone: 'all',          // 'all' | 'with' | 'without' | materialId
        plating: 'all',
        productionType: 'all', // 'all' | 'InHouse' | 'Imported'
        collection: 'all', theme: 'all', componentFamily: 'all',     // 'all' | collectionId string
    });

    const [sortBy, setSortBy] = useState<RegistrySortMode>('sku_asc');

    const [showFiltersSidebar, setShowFiltersSidebar] = useState(false);
    const [showPrintModal, setShowPrintModal] = useState(false);
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
    const [selectedVariantSuffix, setSelectedVariantSuffix] = useState<string | undefined>(undefined);
    const [isCreating, setIsCreating] = useState(false);
    const [productToDuplicate, setProductToDuplicate] = useState<Product | null>(null);
    const [showStxOnly, setShowStxOnly] = useState(false);
    const [showScanner, setShowScanner] = useState(false);

    const handleProductSelect = useCallback((product: Product) => {
        setSelectedVariantSuffix(undefined);
        setSelectedProduct(product);
    }, []);
    const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
    const [selectedSkus, setSelectedSkus] = useState<Set<string>>(new Set());
    const [editingPrice, setEditingPrice] = useState<{ sku: string, price: string } | null>(null);
    const [priceEditUsedFormula, setPriceEditUsedFormula] = useState<string | null>(null);

    const [showFab, setShowFab] = useState(false);
    // The registry has a single scrollbar: the app's page scroller. The list flows inside it.
    const listRef = useRef<HTMLDivElement>(null);
    const getPageScroller = useCallback(
        () => (listRef.current?.closest('main > div.overflow-y-auto') ?? document.querySelector('main > div.overflow-y-auto')) as HTMLElement | null,
        [],
    );
    // Distance from the top of the page scroller's content to the list (header + toolbar height).
    const [listOffset, setListOffset] = useState(0);
    const headerRef = useRef<HTMLDivElement>(null);
    /** The virtualized rows, below the list's sticky column header. */
    const rowsRef = useRef<HTMLDivElement>(null);

    const productsMap = useMemo(() => {
        const map = new Map<string, Product>();
        if (products) {
            products.forEach(p => map.set(p.sku, p));
        }
        return map;
    }, [products]);

    const materialsMap = useMemo(() => {
        const map = new Map<string, Material>();
        if (materials) {
            materials.forEach(material => map.set(material.id, material));
        }
        return map;
    }, [materials]);

    // Συνδεδεμένα Προϊόντα: one stable array per SKU so memoised cards only re-render when their set changes.
    const linkIndex = useProductLinkIndex(products);
    const linkedSkusBySku = useMemo(() => {
        const map = new Map<string, string[]>();
        linkIndex.bySku.forEach((_groups, sku) => map.set(sku, getLinkedSkus(sku, linkIndex)));
        return map;
    }, [linkIndex]);
    const quickViews = useProductQuickViews<Product>({
        index: linkIndex,
        productsBySku: productsMap,
        toFanItem: productToFanItem,
        onOpenProduct: handleProductSelect,
    });
    const { openLinks, zoomProduct } = quickViews;
    const handleOpenLinks = useCallback((product: Product, anchor: HTMLElement) => openLinks(product.sku, anchor), [openLinks]);
    const handleZoomImage = useCallback((product: Product) => zoomProduct(product.sku, product.image_url, product.category), [zoomProduct]);
    const [linkedOnly, setLinkedOnly] = useState(false);

    const baseProducts = useMemo(() => {
        if (!products) return [];
        return products.filter(p => showStxOnly ? p.is_component : !p.is_component);
    }, [products, showStxOnly]);

    const stoneMaterialIds = useMemo(() => {
        if (!materials) return new Set<string>();
        return new Set(materials.filter(m => isStoneResource(m)).map(m => m.id));
    }, [materials]);

    const searchableProducts = useMemo(() => {
        return buildSearchableProducts(baseProducts, stoneMaterialIds, collections || []);
    }, [baseProducts, stoneMaterialIds, collections]);

    const deferredSearchTerm = React.useDeferredValue(searchTerm);

    const groupedCategories = useMemo(() => {
        return getGroupedProductCategories(baseProducts);
    }, [baseProducts]);

    // Compute distinct stone codes (from variant suffixes) present in gender-filtered base products
    const availableStones = useMemo(() => {
        return getAvailableRegistryStones(searchableProducts, filterGender);
    }, [searchableProducts, filterGender]);

    const filteredProducts = useMemo(() => {
        const result = filterRegistryProducts(searchableProducts, {
            category: filterCategory,
            gender: filterGender,
            searchTerm: deferredSearchTerm,
            stone: subFilters.stone,
            plating: subFilters.plating,
            productionType: subFilters.productionType,
            collection: subFilters.collection,
            theme: showStxOnly ? 'all' : subFilters.theme,
            componentFamily: showStxOnly ? subFilters.componentFamily : 'all',
            sortBy,
        });
        return linkedOnly ? result.filter((product) => linkIndex.bySku.has(product.sku)) : result;
    }, [searchableProducts, deferredSearchTerm, filterCategory, filterGender, subFilters, sortBy, linkedOnly, linkIndex]);

    // Pagination state for table mode
    const [tablePage, setTablePage] = useState(0);
    const TABLE_PAGE_SIZE = 50;

    const allTableVariants = useMemo(() => {
        if (viewMode !== 'table') return [];
        const traits = parseSkuTraits(deferredSearchTerm);
        return filteredProducts.flatMap((product) => {
            if (product.variants && product.variants.length > 0) {
                const fitting = traits && new Set(matchingTraitSuffixes(traits, product));
                return product.variants.filter((variant) => !fitting || fitting.has(variant.suffix)).map((variant) => ({
                    masterSku: product.sku,
                    variantSku: `${product.sku}${variant.suffix}`,
                    product,
                    variant,
                    label: variant.description || variant.suffix || 'Λουστρέ',
                    image: product.image_url
                }));
            }

            return [{
                masterSku: product.sku,
                variantSku: product.sku,
                product,
                variant: null,
                label: 'Βασικό',
                image: product.image_url
            }];
        });
    }, [deferredSearchTerm, filteredProducts, viewMode]);

    const printableSkuMap = useMemo(() => buildPrintableSkuMap(products), [products]);

    // Grid pagination
    const [gridPage, setGridPage] = useState(0);
    useRestartDraft('Τιμή SKU', editingPrice, { enabled: !!editingPrice, identity: editingPrice?.sku });

    const GRID_PAGE_SIZE = 60;

    // Reset pages only when the actual filter/sort/view inputs change. Keying this on
    // `filteredProducts` would also reset on every realtime cache rebuild of the products
    // array (which happens even for a photo-only update), bouncing the user to page 1.
    useEffect(() => {
        setTablePage(0);
        setGridPage(0);
    }, [deferredSearchTerm, filterCategory, filterGender, subFilters, sortBy, showStxOnly, viewMode, linkedOnly]);

    const pagedProducts = useMemo(() => {
        const start = gridPage * GRID_PAGE_SIZE;
        return filteredProducts.slice(start, start + GRID_PAGE_SIZE);
    }, [filteredProducts, gridPage]);

    const totalGridPages = Math.ceil(filteredProducts.length / GRID_PAGE_SIZE);

    // Keep the current page valid when the list shrinks (e.g. a realtime deletion).
    useEffect(() => {
        setGridPage((page) => Math.min(page, Math.max(0, totalGridPages - 1)));
    }, [totalGridPages]);

    // Only the current page slice is fed to the virtualizer
    const tableVariantRows = useMemo(() => {
        const start = tablePage * TABLE_PAGE_SIZE;
        return allTableVariants.slice(start, start + TABLE_PAGE_SIZE);
    }, [allTableVariants, tablePage]);

    const totalTablePages = Math.ceil(allTableVariants.length / TABLE_PAGE_SIZE);

    // Keep the current page valid when the list shrinks (e.g. a realtime deletion).
    useEffect(() => {
        setTablePage((page) => Math.min(page, Math.max(0, totalTablePages - 1)));
    }, [totalTablePages]);

    const tableVariants = useMemo(() => {
        if (!settings || !materials || !products) return [] as TableVariant[];
        return buildRegistryTableVariants(tableVariantRows, settings, materials, products, productsMap, materialsMap);
    }, [tableVariantRows, settings, materials, products, productsMap, materialsMap]);

    const rowCount = tableVariants.length;

    const measureListOffset = useCallback(() => {
        const list = rowsRef.current ?? listRef.current;
        const scroller = getPageScroller();
        if (!list || !scroller) return;
        const offset = Math.round(list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop);
        setListOffset(prev => (Math.abs(prev - offset) > 1 ? offset : prev));
    }, [getPageScroller]);

    // Re-measure after every render (filter chips wrapping, view switches) and on header/viewport resizes.
    useLayoutEffect(() => { measureListOffset(); });
    useEffect(() => {
        const header = headerRef.current;
        if (!header || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() => measureListOffset());
        observer.observe(header);
        window.addEventListener('resize', measureListOffset);
        return () => { observer.disconnect(); window.removeEventListener('resize', measureListOffset); };
    });

    const rowVirtualizer = useVirtualizer({
        count: rowCount,
        getScrollElement: getPageScroller,
        estimateSize: () => 64,
        overscan: 8,
        scrollMargin: listOffset,
    });

    /** On page change, bring the first row into view (only if the user scrolled past it). */
    const scrollListToTop = () => {
        const scroller = getPageScroller();
        if (!scroller) return;
        const target = Math.max(0, listOffset - (rowsRef.current ? 56 : 16));
        if (scroller.scrollTop > target) scroller.scrollTo({ top: target });
    };

    useEffect(() => {
        setSelectedSkus(new Set());
    }, [viewMode, showStxOnly]);

    useEffect(() => {
        const scrollContainer = getPageScroller();
        if (!scrollContainer) return;
        const handleScroll = () => {
            if (headerRef.current) {
                const headerBottomPosition = headerRef.current.getBoundingClientRect().bottom;
                setShowFab(headerBottomPosition < 20);
            }
        };
        scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
        return () => scrollContainer.removeEventListener('scroll', handleScroll);
    }, [getPageScroller]);

    // Dashboard / other pages can hand over a SKU: open it straight away when it exists.
    const handoffResolved = useRef(false);
    useEffect(() => {
        if (!handoffSku || handoffResolved.current || !products) return;
        handoffResolved.current = true;
        const match = findProductByScannedCode(handoffSku, products);
        if (match) {
            setSelectedVariantSuffix(match.variant?.suffix);
            setSelectedProduct(match.product);
        } else {
            showToast(`Ο κωδικός ${handoffSku} δεν υπάρχει στο Μητρώο.`, 'info');
        }
    }, [handoffSku, products, showToast]);

    // From the search window. A product being written is never replaced.
    const wizardBusy = () => {
        if (!isCreating) return false;
        showToast('Ολοκληρώστε ή κλείστε πρώτα το προϊόν που έχετε ανοιχτό.', 'info');
        return true;
    };
    useOpenRequest('product', !!products, ({ sku }) => {
        const product = products?.find(p => p.sku === sku);
        if (product && !wizardBusy()) handleProductSelect(product);
    });
    useOpenRequest('new-product', true, () => { if (!wizardBusy()) setIsCreating(true); });

    const handleGlobalScan = (code: string) => {
        if (!products) return;
        const match = findProductByScannedCode(code, products);
        if (match) {
            setSelectedVariantSuffix(match.variant?.suffix);
            setSelectedProduct(match.product);
            setShowScanner(false);
        } else {
            showToast(`Ο κωδικός ${code} δεν βρέθηκε.`, 'error');
        }
    };

    // "/" focuses the search box from anywhere on the page (unless typing elsewhere).
    const searchInputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
            const target = e.target as HTMLElement | null;
            if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
            if (selectedProduct || isCreating) return;
            e.preventDefault();
            searchInputRef.current?.focus();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [selectedProduct, isCreating]);

    // Summary of what is currently on screen (follows search + filters).
    const registryStats = useMemo(() => {
        let variants = 0;
        let inHouse = 0;
        let imported = 0;
        let unpriced = 0;
        filteredProducts.forEach(p => {
            variants += p.variants?.length || 0;
            if (p.production_type === ProductionType.Imported) imported++;
            else inHouse++;
            const hasPrice = (p.selling_price || 0) > 0 || (p.variants || []).some(v => (v.selling_price || 0) > 0);
            if (!p.is_component && !hasPrice) unpriced++;
        });
        return { codes: baseProducts.length, variants, inHouse, imported, unpriced };
    }, [filteredProducts, baseProducts.length]);

    useEscapeToClose(() => setShowPrintModal(false), !showPrintModal);
    useEscapeToClose(() => setShowFiltersSidebar(false), !showFiltersSidebar);

    if (loadingProducts || loadingMaterials || loadingMolds || !settings || !products || !materials || !molds || !collections) {
        return <IliosLoader shape="cards" withHeader label="Φόρτωση μητρώου" />;
    }

    const toggleSelection = (sku: string) => {
        const newSet = new Set(selectedSkus);
        if (newSet.has(sku)) newSet.delete(sku);
        else newSet.add(sku);
        setSelectedSkus(newSet);
    };

    const handleSelectAll = () => {
        if (viewMode === 'table') {
            if (selectedSkus.size === tableVariants.length) {
                setSelectedSkus(new Set());
            } else {
                setSelectedSkus(new Set(tableVariants.map(t => t.variantSku)));
            }
        } else {
            if (selectedSkus.size === filteredProducts.length) {
                setSelectedSkus(new Set());
            } else {
                setSelectedSkus(new Set(filteredProducts.map(p => p.sku)));
            }
        }
    };

    const handleBulkPrint = (format: 'standard' | 'retail') => {
        if (!setPrintItems || !products || !settings || !materials) return;
        const itemsToPrint = Array.from(selectedSkus).map(sku => {
            const printable = printableSkuMap.get(sku);
            if (!printable) return null;
            return { product: printable.product, variant: printable.variant, quantity: 1, format };
        }).filter(Boolean) as any[];
        setPrintItems(itemsToPrint);
        setSelectedSkus(new Set());
        setShowPrintModal(false);
    };

    const handleSavePrice = async (sku: string) => {
        if (!editingPrice || editingPrice.sku !== sku || !products) return;
        const newPrice = parseFloat(editingPrice.price.replace(',', '.'));
        if (isNaN(newPrice) || newPrice < 0) {
            setEditingPrice(null);
            setPriceEditUsedFormula(null);
            return;
        }

        const usedFormulaFill = priceEditUsedFormula === sku;

        if (viewMode === 'table') {
            const tableItem = tableVariants.find(t => t.variantSku === sku);
            if (tableItem) {
                const manualOverride = resolveSellingPriceManualOverride(
                    newPrice,
                    tableItem.suggestedPrice,
                    usedFormulaFill,
                );
                const masterProduct = { ...tableItem.product };
                if (tableItem.variant && masterProduct.variants) {
                    const vIndex = masterProduct.variants.findIndex(v => v.suffix === tableItem.variant!.suffix);
                    if (vIndex !== -1) {
                        const variant = masterProduct.variants[vIndex];
                        try {
                            await productsRepository.saveProductVariant({
                                product_sku: masterProduct.sku,
                                suffix: variant.suffix,
                                description: variant.description,
                                stock_qty: variant.stock_qty,
                                active_price: variant.active_price,
                                selling_price: newPrice,
                                selling_price_manual_override: manualOverride,
                            });
                            invalidateProductsAndCatalog(queryClient);
                            showToast(`Η τιμή για ${sku} αποθηκεύτηκε`, 'success');
                        } catch (e) {
                            showToast('Σφάλμα αποθήκευσης τιμής', 'error');
                        }
                    }
                } else {
                    masterProduct.selling_price = newPrice;
                    masterProduct.selling_price_manual_override = manualOverride;
                    try {
                        await productsRepository.saveProduct(masterProduct);
                        invalidateProductsAndCatalog(queryClient);
                        showToast(`Η τιμή για ${sku} αποθηκεύτηκε`, 'success');
                    } catch (e) {
                        showToast('Σφάλμα αποθήκευσης τιμής', 'error');
                    }
                }
            }
        } else {
            const product = products.find(p => p.sku === sku);
            if (product && product.selling_price !== newPrice) {
                try {
                    await productsRepository.saveProduct({
                        ...product,
                        selling_price: newPrice,
                        selling_price_manual_override: true,
                    });
                    invalidateProductsAndCatalog(queryClient);
                    showToast(`Η τιμή για ${sku} αποθηκεύτηκε`, 'success');
                } catch (error) {
                    showToast('Σφάλμα αποθήκευσης τιμής', 'error');
                }
            }
        }
        setEditingPrice(null);
        setPriceEditUsedFormula(null);
    };

    if (isCreating) {
        return <NewProduct
            products={products}
            materials={materials}
            molds={molds}
            duplicateTemplate={productToDuplicate || undefined}
            onCancel={() => {
                setIsCreating(false);
                setProductToDuplicate(null);
            }}
        />;
    }

    const activeFilterChips: { key: string; label: string; clear: () => void }[] = [];
    if (filterGender !== 'All') activeFilterChips.push({ key: 'gender', label: genderFilters.find(f => f.value === filterGender)?.label || filterGender, clear: () => setFilterGender('All') });
    if (filterCategory !== 'All') activeFilterChips.push({ key: 'category', label: filterCategory, clear: () => setFilterCategory('All') });
    if (subFilters.stone !== 'all') activeFilterChips.push({
        key: 'stone',
        label: stoneFilters.find(f => f.value === subFilters.stone)?.label || availableStones.find(st => st.id === subFilters.stone)?.name || subFilters.stone,
        clear: () => setSubFilters(p => ({ ...p, stone: 'all' })),
    });
    if (subFilters.plating !== 'all') activeFilterChips.push({ key: 'plating', label: platingFilters.find(f => f.value === subFilters.plating)?.label || subFilters.plating, clear: () => setSubFilters(p => ({ ...p, plating: 'all' })) });
    if (subFilters.productionType !== 'all') activeFilterChips.push({ key: 'productionType', label: subFilters.productionType === 'InHouse' ? 'Ιδιοπαραγωγή' : 'Εισαγωγή', clear: () => setSubFilters(p => ({ ...p, productionType: 'all' })) });
    if (!showStxOnly && subFilters.theme !== 'all') activeFilterChips.push({ key: 'theme', label: productThemeLabel(subFilters.theme as any), clear: () => setSubFilters(previous => ({ ...previous, theme: 'all' })) });
    if (showStxOnly && subFilters.componentFamily !== 'all') activeFilterChips.push({ key: 'componentFamily', label: componentFamilyLabel(subFilters.componentFamily as ComponentFamily), clear: () => setSubFilters(previous => ({ ...previous, componentFamily: 'all' })) });
    if (subFilters.collection !== 'all') activeFilterChips.push({ key: 'collection', label: collectionOptions.find(c => c.id === subFilters.collection)?.name || 'Συλλογή', clear: () => setSubFilters(p => ({ ...p, collection: 'all' })) });
    if (linkedOnly) activeFilterChips.push({ key: 'linked', label: 'Σε σετ', clear: () => setLinkedOnly(false) });
    const clearAllFilters = () => {
        setFilterGender('All');
        setFilterCategory('All');
        setSubFilters({ stone: 'all', plating: 'all', productionType: 'all', collection: 'all', theme: 'all', componentFamily: 'all' });
        setLinkedOnly(false);
    };

    const rangeText = (page: number, size: number, total: number) =>
        `${formatNumber(page * size + 1)}–${formatNumber(Math.min(total, (page + 1) * size))} από ${formatNumber(total)}`;
    const isTable = viewMode === 'table';
    const totalPages = isTable ? totalTablePages : totalGridPages;
    const allOnPageSelected = tableVariants.length > 0 && selectedSkus.size === tableVariants.length;
    const hasSelection = isTable && selectedSkus.size > 0;

    return (
        <div className="flex flex-col gap-4">
            <DesktopPageHeader
                ref={headerRef}
                icon={showStxOnly ? Puzzle : Database}
                title="Μητρώο Κωδικών"
                tail={(
                    <>
                        <SegmentedControl<'products' | 'stx'>
                            label="Τύπος κωδικών"
                            value={showStxOnly ? 'stx' : 'products'}
                            onChange={(value) => setShowStxOnly(value === 'stx')}
                            options={[
                                { value: 'products', label: 'Προϊόντα' },
                                { value: 'stx', label: 'Εξαρτήματα' },
                            ]}
                        />
                        <Button icon={ScanLine} onClick={() => setShowScanner(true)}>Σάρωση</Button>
                        <HeaderPrimaryButton icon={Plus} onClick={() => setIsCreating(true)}>Νέο Προϊόν</HeaderPrimaryButton>
                    </>
                )}
                below={(
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <SearchField
                                ref={searchInputRef}
                                label="Αναζήτηση κωδικού ή κατηγορίας"
                                placeholder="Κωδικός, κατηγορία, φινίρισμα ή πέτρα, π.χ. XLR"
                                value={searchTerm}
                                onChange={setSearchTerm}
                                onKeyDown={(e) => { if (e.key === 'Escape') { setSearchTerm(''); e.currentTarget.blur(); } }}
                                trailing={<kbd className="mr-1.5 hidden rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 md:block">/</kbd>}
                                className="min-w-64 flex-1"
                            />
                            <RegistrySortSelect value={sortBy} onChange={setSortBy} className="w-52" />
                            <Button icon={SlidersHorizontal} onClick={() => setShowFiltersSidebar(true)} aria-haspopup="dialog" className={activeFilterChips.length > 0 ? 'border-laurel-500! bg-laurel-50!' : ''}>
                                Φίλτρα
                                {activeFilterChips.length > 0 && (
                                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-laurel-600 px-1 text-[11px] tabular-nums text-white">{formatNumber(activeFilterChips.length)}</span>
                                )}
                            </Button>
                            <SegmentedControl<'grid' | 'table'>
                                label="Προβολή"
                                value={viewMode}
                                onChange={setViewMode}
                                options={[
                                    { value: 'grid', label: 'Κάρτες', icon: LayoutGrid, iconOnly: true },
                                    { value: 'table', label: 'Λίστα παραλλαγών', icon: List, iconOnly: true },
                                ]}
                            />
                        </div>
                        <SkuSearchHint query={searchTerm} onChange={setSearchTerm} />

                        <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-500">
                            <p className="tabular-nums">
                                <span className="font-semibold text-slate-900">{formatNumber(filteredProducts.length)}</span>
                                {filteredProducts.length !== registryStats.codes ? ` από ${formatNumber(registryStats.codes)}` : ''} {showStxOnly ? 'εξαρτήματα' : 'κωδικοί'}
                                <span title="Παραλλαγές των κωδικών που εμφανίζονται"> · {formatNumber(registryStats.variants)} παραλλαγές</span>
                                {registryStats.unpriced > 0 && (
                                    <span className="font-semibold text-red-700" title="Κωδικοί χωρίς τιμή χονδρικής σε κανένα σημείο"> · {formatNumber(registryStats.unpriced)} χωρίς τιμή</span>
                                )}
                            </p>
                            {activeFilterChips.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {activeFilterChips.map(chip => (
                                        <button
                                            key={chip.key}
                                            type="button"
                                            onClick={chip.clear}
                                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-white pl-3 pr-2 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-900"
                                            title="Αφαίρεση φίλτρου"
                                        >
                                            {chip.label}
                                            <X size={13} className="text-slate-400" aria-hidden />
                                        </button>
                                    ))}
                                    <Button size="sm" variant="quiet" onClick={clearAllFilters}>Καθαρισμός όλων</Button>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            />

            <div ref={listRef} className="relative">
                {viewMode === 'grid' ? (
                    /* ── GRID (PAGINATED) ── */
                    filteredProducts.length > 0 ? (
                        <div
                            className="grid gap-4"
                            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 210px), 1fr))' }}
                        >
                            {pagedProducts.map(product => (
                                <div key={product.sku}>
                                    <ProductCard
                                        product={product}
                                        search={deferredSearchTerm}
                                        settings={settings}
                                        materials={materials}
                                        allProducts={products}
                                        productsMap={productsMap}
                                        materialsMap={materialsMap}
                                        onSelectProduct={handleProductSelect}
                                        isSelected={selectedSkus.has(product.sku)}
                                        linkedSkus={linkedSkusBySku.get(product.sku)}
                                        onOpenLinks={handleOpenLinks}
                                        onZoomImage={handleZoomImage}
                                    />
                                </div>
                            ))}
                        </div>
                    ) : (
                        <EmptyState
                            icon={Database}
                            title="Δεν βρέθηκαν κωδικοί με αυτά τα κριτήρια."
                            hint="Δοκιμάστε άλλη αναζήτηση ή καθαρίστε τα φίλτρα."
                            action={activeFilterChips.length > 0 ? <Button onClick={clearAllFilters}>Καθαρισμός φίλτρων</Button> : undefined}
                        />
                    )
                ) : (
                    /* ── TABLE (VIRTUALIZED) ── */
                    allTableVariants.length > 0 ? (
                        <div role="table" aria-label="Λίστα παραλλαγών" className="rounded-2xl border border-slate-200 bg-white">
                            <div role="row" className={`${TABLE_GRID} sticky -top-4 z-20 h-10 md:-top-6 rounded-t-2xl ${TABLE_HEAD}`}>
                                <span role="columnheader" className="grid place-items-center">
                                    <input
                                        type="checkbox"
                                        checked={allOnPageSelected}
                                        onChange={handleSelectAll}
                                        aria-label="Επιλογή όλων στη σελίδα"
                                        className="h-4 w-4 cursor-pointer accent-ink"
                                    />
                                </span>
                                <span role="columnheader" className="sr-only">Φωτογραφία</span>
                                <span role="columnheader" className="col-start-3">Κωδικός</span>
                                <span role="columnheader" className="hidden text-right md:block">Βάρος</span>
                                <span role="columnheader" className="hidden text-right md:block">Κόστος</span>
                                <span role="columnheader" className="hidden text-right md:block">Περιθώριο</span>
                                <span role="columnheader" className="text-right">Χονδρική</span>
                            </div>
                            <div ref={rowsRef} role="rowgroup" style={{ height: `${rowVirtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}>
                            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                                const item = tableVariants[virtualRow.index];
                                if (!item) return null;
                                const isSelected = selectedSkus.has(item.variantSku);
                                const profit = item.price - item.cost;
                                const margin = item.price > 0 ? (profit / item.price) * 100 : 0;
                                const invoiceTotalWeight = item.invoiceWeight;
                                const lock = wholesaleLock(item.product, item.variant?.suffix ?? null);
                                const isManualPrice = item.variant ? item.variant.selling_price_manual_override : item.product.selling_price_manual_override;

                                const prevItem = virtualRow.index > 0 ? tableVariants[virtualRow.index - 1] : null;
                                const isFirstInTeam = !prevItem || prevItem.masterSku !== item.masterSku;

                                return (
                                    <div key={item.variantSku} className="absolute top-0 left-0 w-full" style={{ height: `${virtualRow.size}px`, transform: `translateY(${virtualRow.start - rowVirtualizer.options.scrollMargin}px)` }}>
                                        <div role="row" className={`${TABLE_GRID} h-16 transition-colors ${isFirstInTeam && virtualRow.index > 0 ? 'border-t border-slate-200' : ''} ${isSelected ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}>
                                            <label className="grid h-full cursor-pointer place-items-center">
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={() => toggleSelection(item.variantSku)}
                                                    aria-label={`Επιλογή ${item.variantSku}`}
                                                    className="h-4 w-4 cursor-pointer accent-ink"
                                                />
                                            </label>
                                            {isFirstInTeam ? (
                                                <div className="group relative h-13 w-13 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-white" onClick={() => handleProductSelect(item.product)}>
                                                    {item.image
                                                        ? <ProductPhoto sku={item.variantSku} src={item.image} alt={item.variantSku} loading="lazy" className="h-full w-full object-cover" />
                                                        : <div className="grid h-full w-full place-items-center bg-slate-50 text-slate-400"><ImageIcon size={16} /></div>}
                                                    {item.image && (
                                                        <ImageZoomButton size="sm" onZoom={() => handleZoomImage(item.product)} className="absolute inset-0 m-auto" />
                                                    )}
                                                </div>
                                            ) : <span aria-hidden />}
                                            <div className="min-w-0 cursor-pointer" onClick={() => handleProductSelect(item.product)}>
                                                <div className="flex items-center gap-2 text-sm">
                                                    <button type="button" className="cursor-pointer truncate text-left" onClick={(e) => { e.stopPropagation(); handleProductSelect(item.product); }}>
                                                        <SkuColorizedText sku={item.variantSku} gender={item.product.gender} className="cursor-pointer!" />
                                                    </button>
                                                    {isFirstInTeam && linkedSkusBySku.has(item.masterSku) && (
                                                        <LinkedProductsBadge
                                                            tone="light"
                                                            size="sm"
                                                            linkedSkus={linkedSkusBySku.get(item.masterSku)!}
                                                            onOpen={(anchor) => handleOpenLinks(item.product, anchor)}
                                                        />
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-1.5 truncate text-xs text-slate-500">
                                                    <span className="truncate">{item.label}{isFirstInTeam ? ` · ${item.product.category}` : ''}</span>
                                                    {isFirstInTeam && <ComponentFamilyBadge product={item.product} />}
                                                </div>
                                            </div>
                                            <div className="hidden text-right text-sm tabular-nums text-slate-700 md:block">
                                                {isFirstInTeam && (
                                                    <>
                                                        <div className={item.product.skip_casting ? 'text-xs' : ''}>
                                                            {item.product.skip_casting ? SKIP_CASTING_LABEL : `${formatRegistryWeight(item.weight)}g`}
                                                        </div>
                                                        <div className="truncate text-[11px] text-slate-500">
                                                            {item.product.skip_casting && item.weight > 0 ? `${formatRegistryWeight(item.weight)}g · ` : ''}
                                                            <span className={invoiceTotalWeight.source === 'missing' ? 'font-medium text-amber-700' : ''} title="Συνολικό βάρος">
                                                                σύνολο {invoiceTotalWeight.value === null ? '—' : `${formatRegistryWeight(invoiceTotalWeight.value)}g`}
                                                            </span>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                            <div className="hidden justify-self-end md:block">
                                                <HoverTooltip label={<CostBreakdownTip breakdown={item.costBreakdown} total={item.cost} />}>
                                                    <button type="button" aria-label={`Ανάλυση κόστους ${item.variantSku}`} className="cursor-help text-sm tabular-nums text-slate-700 underline decoration-slate-300 decoration-dotted underline-offset-4">
                                                        {formatCurrency(item.cost)}
                                                    </button>
                                                </HoverTooltip>
                                            </div>
                                            <div className={`hidden text-right text-sm font-semibold tabular-nums md:block ${item.price <= 0 ? 'text-slate-400' : margin < 30 ? 'text-red-700' : margin < 50 ? 'text-amber-700' : 'text-emerald-700'}`}>
                                                {item.price > 0 ? `${formatDecimal(margin, 0)}%` : '—'}
                                            </div>
                                            <div className="text-right">
                                                {editingPrice?.sku === item.variantSku ? (
                                                    <div className="flex items-center justify-end gap-1">
                                                        <IconButton
                                                            icon={Wand2}
                                                            size="sm"
                                                            label={`Προτεινόμενη τιμή · ${getActiveMethodName(settings)}`}
                                                            onMouseDown={(e) => e.preventDefault()}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setPriceEditUsedFormula(item.variantSku);
                                                                setEditingPrice({ sku: item.variantSku, price: item.suggestedPrice.toString() });
                                                            }}
                                                        />
                                                        <input
                                                            autoFocus
                                                            type="text"
                                                            inputMode="decimal"
                                                            aria-label={`Χονδρική τιμή ${item.variantSku}`}
                                                            className={`${INPUT} h-9 w-24! text-right font-semibold tabular-nums`}
                                                            value={editingPrice.price}
                                                            onChange={e => setEditingPrice({ sku: item.variantSku, price: e.target.value })}
                                                            onKeyDown={e => { if (e.key === 'Enter') handleSavePrice(item.variantSku); if (e.key === 'Escape') setEditingPrice(null); }}
                                                            onBlur={() => handleSavePrice(item.variantSku)}
                                                        />
                                                    </div>
                                                ) : lock ? (
                                                    <div className="py-1 text-base font-semibold tabular-nums text-slate-900">{formatCurrency(item.price)}</div>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        title="Αλλαγή τιμής"
                                                        className="group -mr-2 inline-flex items-center gap-2 rounded-lg px-2 py-1 text-base font-semibold tabular-nums text-slate-900 transition-colors hover:bg-slate-200/60"
                                                        onClick={(e) => { e.stopPropagation(); setPriceEditUsedFormula(null); setEditingPrice({ sku: item.variantSku, price: item.price.toString() }); }}
                                                    >
                                                        <Edit3 size={13} className="text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                                                        {formatCurrency(item.price)}
                                                    </button>
                                                )}
                                                {lock ? (
                                                    <div className="flex justify-end"><WholesaleLockMark lock={lock} className="text-[11px]" /></div>
                                                ) : isManualPrice && (
                                                    <div className="text-[11px] font-medium text-amber-700">Χειροκίνητη</div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                            </div>
                        </div>
                    ) : (
                        <EmptyState
                            icon={Database}
                            title="Δεν βρέθηκαν κωδικοί με αυτά τα κριτήρια."
                            hint="Δοκιμάστε άλλη αναζήτηση ή καθαρίστε τα φίλτρα."
                            action={activeFilterChips.length > 0 ? <Button onClick={clearAllFilters}>Καθαρισμός φίλτρων</Button> : undefined}
                        />
                    )
                )}
            </div>

            {/* Page footer: stays at the edge of the window as a solid strip, so no card is ever half hidden behind it. */}
            {(totalPages > 1 || showFab || hasSelection) && (
                <div className="sticky -bottom-4 z-30 -mx-4 -mb-4 flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-200 bg-slate-50 px-4 py-2 md:-bottom-6 md:-mx-7 md:-mb-6 md:px-7">
                    {hasSelection ? (
                        <div className="flex items-center gap-2" aria-live="polite">
                            <span className="text-sm font-semibold tabular-nums text-slate-900">{formatCount(selectedSkus.size, 'επιλεγμένο', 'επιλεγμένα')}</span>
                            <Button size="sm" onClick={handleSelectAll}>{allOnPageSelected ? 'Αποεπιλογή' : 'Όλα της σελίδας'}</Button>
                            <Button size="sm" variant="quiet" onClick={() => setSelectedSkus(new Set())}>Ακύρωση</Button>
                        </div>
                    ) : (
                        <span className="text-sm tabular-nums text-slate-500">
                            {isTable
                                ? allTableVariants.length > 0 && `${rangeText(tablePage, TABLE_PAGE_SIZE, allTableVariants.length)} παραλλαγές`
                                : filteredProducts.length > 0 && `${rangeText(gridPage, GRID_PAGE_SIZE, filteredProducts.length)} ${showStxOnly ? 'εξαρτήματα' : 'προϊόντα'}`}
                        </span>
                    )}
                    {totalPages > 1 && (
                        <Pager
                            page={isTable ? tablePage : gridPage}
                            totalPages={totalPages}
                            onPageChange={(page) => { (isTable ? setTablePage : setGridPage)(page); scrollListToTop(); }}
                        />
                    )}
                    {/* Keeps its width while hidden, so the page numbers do not jump. */}
                    {hasSelection ? (
                        <Button variant="primary" icon={Printer} onClick={() => setShowPrintModal(true)}>Εκτύπωση</Button>
                    ) : (
                        <Button variant="primary" icon={Plus} onClick={() => setIsCreating(true)} className={showFab ? '' : 'invisible'}>Νέο Προϊόν</Button>
                    )}
                </div>
            )}

            {selectedProduct && (
                <ProductDetails
                    key={selectedProduct.sku}
                    product={selectedProduct}
                    initialVariantSuffix={selectedVariantSuffix}
                    allProducts={products}
                    allMaterials={materials}
                    onClose={() => {
                        setSelectedProduct(null);
                        setSelectedVariantSuffix(undefined);
                    }}
                    setPrintItems={setPrintItems || (() => { })}
                    settings={settings}
                    collections={collections}
                    allMolds={molds}
                    viewMode="registry"
                    onOpenProduct={handleProductSelect}
                    onDuplicate={(prod) => {
                        setProductToDuplicate(prod);
                        setSelectedProduct(null);
                        setSelectedVariantSuffix(undefined);
                        setIsCreating(true);
                    }}
                />
            )}

            {quickViews.element}

            {showScanner && <BarcodeScanner products={products} onScan={handleGlobalScan} onClose={() => setShowScanner(false)} />}

            {/* Print Format Modal */}
            {showPrintModal && (
                <div className={`fixed inset-0 z-300 flex items-center justify-center p-4 ${OVERLAY}`} onClick={() => setShowPrintModal(false)}>
                    <div role="dialog" aria-modal="true" aria-labelledby="registry-print-title" className={`${DIALOG} w-full max-w-md`} onClick={e => e.stopPropagation()}>
                        <DialogHeader
                            icon={Printer}
                            titleId="registry-print-title"
                            title="Εκτύπωση ετικετών"
                            description={formatCount(selectedSkus.size, 'κωδικός επιλεγμένος', 'κωδικοί επιλεγμένοι')}
                            onClose={() => setShowPrintModal(false)}
                        />
                        <div className="divide-y divide-slate-100">
                            {([
                                { format: 'standard', title: 'Χονδρική', hint: 'Η ετικέτα γράφει τιμή χονδρικής' },
                                { format: 'retail', title: 'Λιανική', hint: 'Η ετικέτα γράφει τιμή λιανικής' },
                            ] as const).map(({ format, title, hint }) => (
                                <button key={format} type="button" onClick={() => handleBulkPrint(format)} className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-slate-50">
                                    <Tag size={18} className="shrink-0 text-slate-400" aria-hidden />
                                    <span className="flex-1">
                                        <span className="block text-sm font-semibold text-slate-900">{title}</span>
                                        <span className="block text-sm text-slate-500">{hint}</span>
                                    </span>
                                    <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                                </button>
                            ))}
                        </div>
                        <DialogFooter><Button onClick={() => setShowPrintModal(false)}>Ακύρωση</Button></DialogFooter>
                    </div>
                </div>
            )}

            {/* Sidebar Filters Drawer */}
            {showFiltersSidebar && (
                <div className={`fixed inset-0 z-200 flex justify-end ${OVERLAY}`} onClick={() => setShowFiltersSidebar(false)}>
                    <div role="dialog" aria-modal="true" aria-labelledby="registry-filters-title" className={`${DRAWER} w-full max-w-md`} onClick={e => e.stopPropagation()}>
                        <DialogHeader
                            icon={SlidersHorizontal}
                            titleId="registry-filters-title"
                            title="Φίλτρα"
                            description={activeFilterChips.length > 0 ? formatCount(activeFilterChips.length, 'ενεργό φίλτρο', 'ενεργά φίλτρα') : 'Κανένα ενεργό φίλτρο'}
                            onClose={() => setShowFiltersSidebar(false)}
                        />

                        <div className="custom-scrollbar flex-1 overflow-y-auto p-5">
                            {!showStxOnly && (
                                <FilterGroup title="Φύλο / Είδος">
                                    <div className="flex flex-wrap gap-2">
                                        {genderFilters.map(f => (
                                            <FilterChip key={f.value} active={filterGender === f.value} onClick={() => setFilterGender(f.value)}>{f.label}</FilterChip>
                                        ))}
                                    </div>
                                </FilterGroup>
                            )}

                            {!showStxOnly && (
                                <FilterGroup title="Τύπος παραγωγής">
                                    <div className="flex flex-wrap gap-2">
                                        {[
                                            { label: 'Όλα', value: 'all', icon: undefined, count: undefined },
                                            { label: 'Ιδιοπαραγωγή', value: 'InHouse', icon: Factory, count: registryStats.inHouse },
                                            { label: 'Εισαγωγή', value: 'Imported', icon: ShoppingBag, count: registryStats.imported },
                                        ].map(f => (
                                            <FilterChip key={f.value} icon={f.icon} count={f.count} active={subFilters.productionType === f.value} onClick={() => setSubFilters(p => ({ ...p, productionType: f.value }))}>
                                                {f.label}
                                            </FilterChip>
                                        ))}
                                    </div>
                                </FilterGroup>
                            )}

                            <FilterGroup title="Κατηγορία">
                                <div className="custom-scrollbar max-h-60 overflow-y-auto rounded-xl border border-slate-200 p-1">
                                    {[
                                        { value: 'All', label: 'Όλες οι κατηγορίες', child: false },
                                        ...groupedCategories.parents.flatMap(parent => [
                                            { value: parent, label: parent, child: false },
                                            ...Array.from((groupedCategories.children.get(parent) || new Set<string>()) as Set<string>)
                                                .map(child => ({ value: child, label: child.replace(parent, '').trim(), child: true })),
                                        ]),
                                    ].map(option => {
                                        const active = filterCategory === option.value;
                                        return (
                                            <button
                                                key={option.value}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => setFilterCategory(option.value)}
                                                className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-lg py-1.5 pr-3 text-left text-sm transition-colors ${option.child ? 'pl-7' : 'pl-3 font-medium'} ${active ? 'bg-laurel-50 font-semibold text-slate-900' : option.child ? 'text-slate-600 hover:bg-slate-50' : 'text-slate-800 hover:bg-slate-50'}`}
                                            >
                                                {option.label}
                                                {active && <Check size={15} className="shrink-0 text-laurel-600" aria-hidden />}
                                            </button>
                                        );
                                    })}
                                </div>
                            </FilterGroup>

                            <FilterGroup title={showStxOnly ? 'Ομάδα' : 'Θέμα'}>
                                {showStxOnly
                                    ? <ComponentFamilyFilter value={subFilters.componentFamily} onChange={value => setSubFilters(previous => ({ ...previous, componentFamily: value }))} />
                                    : <ThemeFilter value={subFilters.theme} onChange={value => setSubFilters(previous => ({ ...previous, theme: value }))} />}
                            </FilterGroup>

                            <FilterGroup title="Πέτρες">
                                {/* Quick toggles */}
                                <div className="flex flex-wrap gap-2">
                                    {stoneFilters.map(f => (
                                        <FilterChip key={f.value} active={subFilters.stone === f.value} onClick={() => setSubFilters(p => ({ ...p, stone: f.value }))}>{f.label}</FilterChip>
                                    ))}
                                </div>
                                {/* Dynamic stone chips: the dot is the stone's own colour */}
                                {splitRegistryStones(availableStones).map(({ label, stones }) => (
                                    <div key={label ?? 'plain'} className="flex flex-wrap items-center gap-1.5">
                                        {label && <span className="w-full text-xs text-slate-500">{label}</span>}
                                        {stones.map(s => {
                                            const isActive = subFilters.stone === s.id;
                                            const isDisabled = subFilters.stone === 'without';
                                            return (
                                                <button
                                                    key={s.id}
                                                    type="button"
                                                    disabled={isDisabled}
                                                    aria-pressed={isActive}
                                                    onClick={() => setSubFilters(p => ({ ...p, stone: isActive ? 'all' : s.id }))}
                                                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${isActive ? 'border-laurel-300 bg-laurel-100 text-laurel-800' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}
                                                >
                                                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${getStoneChipStyle(s.id).dot}`} aria-hidden />
                                                    {s.name}
                                                    <span className={`tabular-nums ${isActive ? 'text-laurel-700' : 'text-slate-500'}`}>{formatNumber(s.count)}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ))}
                            </FilterGroup>

                            <FilterGroup title="Φινίρισμα">
                                <div className="flex flex-wrap gap-2">
                                    {platingFilters.map(f => (
                                        <FilterChip key={f.value} active={subFilters.plating === f.value} onClick={() => setSubFilters(p => ({ ...p, plating: f.value }))}>{f.label}</FilterChip>
                                    ))}
                                </div>
                            </FilterGroup>

                            {!showStxOnly && (
                                <FilterGroup title="Συνδεδεμένα προϊόντα">
                                    <div className="flex flex-wrap gap-2">
                                        <FilterChip active={!linkedOnly} onClick={() => setLinkedOnly(false)}>Όλα</FilterChip>
                                        <FilterChip active={linkedOnly} count={linkIndex.bySku.size} onClick={() => setLinkedOnly(true)}>Σε σετ</FilterChip>
                                    </div>
                                </FilterGroup>
                            )}

                            {!showStxOnly && collectionOptions.length > 0 && (
                                <FilterGroup title="Συλλογή">
                                    <div className="flex flex-wrap gap-2">
                                        <FilterChip active={subFilters.collection === 'all'} onClick={() => setSubFilters(p => ({ ...p, collection: 'all' }))}>Όλες</FilterChip>
                                        {collectionOptions.filter(option => !option.id.startsWith('none')).map(col => (
                                            <FilterChip key={col.id} active={subFilters.collection === String(col.id)} onClick={() => setSubFilters(p => ({ ...p, collection: String(col.id) }))}>{col.name}</FilterChip>
                                        ))}
                                        <UnassignedCollectionSelect options={collectionOptions} value={subFilters.collection} onChange={value => setSubFilters(previous => ({ ...previous, collection: value }))} />
                                    </div>
                                </FilterGroup>
                            )}
                        </div>

                        <DialogFooter>
                            <Button variant="quiet" onClick={clearAllFilters} disabled={activeFilterChips.length === 0}>Καθαρισμός</Button>
                            <Button variant="primary" onClick={() => setShowFiltersSidebar(false)}>
                                Εμφάνιση {formatCount(filteredProducts.length, 'αποτελέσματος', 'αποτελεσμάτων')}
                            </Button>
                        </DialogFooter>
                    </div>
                </div>
            )}
        </div>
    );
}
