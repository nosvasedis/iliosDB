import { matchingTraitSuffixes, parseSkuTraits } from '../../utils/skuTraits';
import { wholesaleLock } from '../../utils/wholesaleLocks';
import { formatDecimal, formatNumber } from '../../utils/numberFormat';
import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Factory, Globe, ImageIcon, Lock } from 'lucide-react';
import { GlobalSettings, Material, Product, ProductVariant, ProductionType } from '../../types';
import { calculateProductCost, estimateVariantCost, formatCurrency } from '../../utils/pricingEngine';
import { resolveInvoiceTotalWeight } from '../../utils/invoiceTotalWeight';
import SkuColorizedText from '../SkuColorizedText';
import ImageZoomButton from '../products/ImageZoomButton';
import LinkedProductsBadge from '../products/LinkedProductsBadge';
import {
    PRODUCTION_TYPE_LABELS,
    SKIP_CASTING_LABEL,
    buildProductCardWeightPresentation,
    formatRegistryWeight,
    shouldShowCardInvoiceTotal,
    type ProductCardWeightPresentation,
} from '../../features/products/productCardPresentation';

interface Props {
    product: Product;
    settings: GlobalSettings;
    materials: Material[];
    allProducts: Product[];
    productsMap?: Map<string, Product>;
    materialsMap?: Map<string, Material>;
    onSelectProduct: (product: Product) => void;
    isSelected: boolean;
    /** Other members of this SKU's sets (Συνδεδεμένα Προϊόντα); keep the array stable between renders. */
    linkedSkus?: string[];
    onOpenLinks?: (product: Product, anchor: HTMLElement) => void;
    onZoomImage?: (product: Product) => void;
    /** What the registry is searched for; a finish or stone chooses the variant shown. */
    search?: string;
}

/** Materials and weight in one quiet line; the full sum of the weight sits in the tooltip. */
const WeightLine: React.FC<{
    weightView: ProductCardWeightPresentation;
    /** `undefined` hides it (same as the metal weight), `null` marks missing data. */
    invoiceTotal: number | null | undefined;
}> = ({ weightView, invoiceTotal }) => {
    const breakdown = [
        `Βασικό ${formatRegistryWeight(weightView.baseWeight)}`,
        weightView.secondaryWeight > 0 ? `δευτερεύον ${formatRegistryWeight(weightView.secondaryWeight)}` : null,
        weightView.stxWeight > 0 ? `STX ${formatRegistryWeight(weightView.stxWeight)}` : null,
    ].filter(Boolean).join(' + ');
    const showMetal = !weightView.skipCasting || weightView.hasWeightBreakdown;

    return (
        <p className="truncate text-xs tabular-nums text-slate-500">
            {weightView.skipCasting ? <span className="font-medium text-slate-700">{SKIP_CASTING_LABEL}{showMetal ? ' · ' : ''}</span> : null}
            {showMetal ? (
                <span
                    className="font-medium text-slate-700"
                    title={weightView.hasWeightBreakdown ? `${breakdown} = ${formatRegistryWeight(weightView.totalWeight)}g` : 'Βάρος'}
                >
                    {formatRegistryWeight(weightView.hasWeightBreakdown ? weightView.totalWeight : weightView.baseWeight)}g
                </span>
            ) : null}
            {invoiceTotal !== undefined ? (
                <span className={invoiceTotal === null ? 'font-medium text-amber-700' : ''} title="Συνολικό βάρος">
                    {' · σύνολο '}{invoiceTotal === null ? '—' : `${formatRegistryWeight(invoiceTotal)}g`}
                </span>
            ) : null}
            {' · '}{weightView.recipeItemCountLabel}
        </p>
    );
};

const ProductCard: React.FC<Props> = React.memo(({
    product,
    settings,
    materials,
    allProducts,
    productsMap,
    materialsMap,
    onSelectProduct,
    isSelected,
    linkedSkus,
    onOpenLinks,
    onZoomImage,
    search,
}) => {
    const [viewIndex, setViewIndex] = useState(0);

    const variants = product.variants || [];
    const hasVariants = variants.length > 0;
    const variantCount = variants.length;

    const sortedVariants = useMemo(() => {
        if (!hasVariants) return [];
        return [...variants].sort((a, b) => {
            const priority = (suffix: string) => {
                if (suffix === '' || !['P', 'D', 'X', 'H'].some(c => suffix.startsWith(c))) return 0;
                if (suffix.startsWith('P')) return 1;
                if (suffix.startsWith('D')) return 2;
                if (suffix.startsWith('X')) return 3;
                if (suffix.startsWith('H')) return 4;
                return 5;
            };
            return priority(a.suffix) - priority(b.suffix);
        });
    }, [hasVariants, variants]);

    // A search for XLR shows the card in its XLR, not in its first variant.
    const [shownFor, setShownFor] = useState<string | undefined>(undefined);
    if (search !== shownFor) {
        setShownFor(search);
        const traits = parseSkuTraits(search);
        const fitting = traits && matchingTraitSuffixes(traits, product);
        if (fitting) setViewIndex(Math.max(0, sortedVariants.findIndex((variant) => fitting.includes(variant.suffix))));
        else if (parseSkuTraits(shownFor)) setViewIndex(0);
    }

    let currentVariant: ProductVariant | null = null;
    if (hasVariants) {
        currentVariant = sortedVariants[viewIndex % variantCount];
    }

    const masterCostCalc = useMemo(
        () => calculateProductCost(product, settings, materials, allProducts, 0, new Set(), undefined, productsMap, materialsMap),
        [product, settings, materials, allProducts, productsMap, materialsMap],
    );
    const masterCost = masterCostCalc.total;

    let displayPrice = product.selling_price;
    let displayCost = masterCost;
    let displaySku = product.sku;
    let displayLabel = 'Βασικό';

    if (currentVariant) {
        displaySku = `${product.sku}${currentVariant.suffix}`;
        displayLabel = currentVariant.description || currentVariant.suffix;
        if (currentVariant.selling_price) displayPrice = currentVariant.selling_price;
        const variantEst = estimateVariantCost(product, currentVariant.suffix, settings, materials, allProducts, undefined, productsMap, materialsMap);
        displayCost = variantEst.total;
    }

    const lock = wholesaleLock(product, currentVariant?.suffix ?? null);
    const profit = displayPrice - displayCost;
    const margin = displayPrice > 0 ? (profit / displayPrice) * 100 : 0;

    const resolvedProductsMap = useMemo(() => {
        if (productsMap) return productsMap;
        return new Map(allProducts.map((item) => [item.sku, item]));
    }, [allProducts, productsMap]);

    const weightView = useMemo(
        () => buildProductCardWeightPresentation(product, resolvedProductsMap),
        [product, resolvedProductsMap],
    );

    const invoiceTotalWeight = useMemo(
        () => resolveInvoiceTotalWeight(product, allProducts, materials),
        [product, allProducts, materials],
    );
    const showInvoiceTotal = shouldShowCardInvoiceTotal(
        weightView.recipeItemCount,
        weightView.totalWeight,
        invoiceTotalWeight,
    );
    const originLabel = PRODUCTION_TYPE_LABELS[product.production_type];
    const isImported = product.production_type === ProductionType.Imported;
    const OriginIcon = isImported ? Globe : Factory;

    const nextView = (event: React.MouseEvent) => {
        event.stopPropagation();
        if (hasVariants) setViewIndex((prev) => (prev + 1) % variantCount);
    };

    const prevView = (event: React.MouseEvent) => {
        event.stopPropagation();
        if (hasVariants) setViewIndex((prev) => (prev - 1 + variantCount) % variantCount);
    };

    return (
        <div
            onClick={() => onSelectProduct(product)}
            className={`group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border bg-white transition-[border-color,box-shadow] duration-200 hover:shadow-md ${isSelected ? 'border-laurel-500 ring-2 ring-laurel-500/25' : 'border-slate-200 hover:border-slate-300'}`}
        >
            <div className="relative aspect-square shrink-0 overflow-hidden border-b border-slate-100 bg-white">
                {product.image_url ? (
                    <img
                        src={product.image_url}
                        alt={product.sku}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                    />
                ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-50 text-xs text-slate-400">
                        <ImageIcon size={32} strokeWidth={1.5} aria-hidden />
                        Χωρίς φωτογραφία
                    </div>
                )}
                {product.image_url && onZoomImage && (
                    <ImageZoomButton onZoom={() => onZoomImage(product)} className="absolute bottom-2 right-2" />
                )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col p-3.5">
                <div className="flex min-h-7 items-start justify-between gap-2">
                    <h3 className="min-w-0 pt-0.5 text-base leading-tight">
                        <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); onSelectProduct(product); }}
                            className="cursor-pointer break-all text-left"
                        >
                            <SkuColorizedText sku={displaySku} gender={product.gender} className="cursor-pointer!" masterClassName="text-slate-900" />
                        </button>
                    </h3>

                    {hasVariants && variantCount > 1 && (
                        <div
                            className="-mr-1.5 flex shrink-0 cursor-default items-center text-slate-500"
                            role="group"
                            aria-label="Παραλλαγή"
                            title={`${formatNumber(variantCount)} παραλλαγές`}
                            onClick={(event) => event.stopPropagation()}
                        >
                            <button type="button" aria-label="Προηγούμενη παραλλαγή" onClick={prevView} className="grid h-7 w-6 place-items-center rounded-lg transition-colors hover:bg-slate-100 hover:text-slate-900">
                                <ChevronLeft size={16} />
                            </button>
                            <span className="min-w-7 text-center text-xs font-medium tabular-nums">
                                {formatNumber((viewIndex % variantCount) + 1)}/{formatNumber(variantCount)}
                            </span>
                            <button type="button" aria-label="Επόμενη παραλλαγή" onClick={nextView} className="grid h-7 w-6 place-items-center rounded-lg transition-colors hover:bg-slate-100 hover:text-slate-900">
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    )}
                </div>

                <p className="mt-0.5 truncate text-xs text-slate-500" title={`${displayLabel} · ${product.category}`}>
                    <span className="font-medium text-slate-700">{displayLabel}</span> · {product.category}
                </p>
                <div className="mt-1 flex min-h-6 items-center gap-1.5">
                    <div className="min-w-0 flex-1">
                        <WeightLine weightView={weightView} invoiceTotal={showInvoiceTotal ? invoiceTotalWeight.value : undefined} />
                    </div>
                    {linkedSkus && linkedSkus.length > 0 && onOpenLinks && (
                        <LinkedProductsBadge tone="light" size="sm" linkedSkus={linkedSkus} onOpen={(anchor) => onOpenLinks(product, anchor)} />
                    )}
                    <span role="img" title={originLabel} aria-label={originLabel} className={isImported ? 'text-violet-700' : 'text-slate-400'}>
                        <OriginIcon size={14} aria-hidden />
                    </span>
                </div>

                <div className="mt-auto pt-3">
                    <div className="flex items-end justify-between gap-3 border-t border-slate-100 pt-3">
                        <div className="min-w-0">
                            <div className="flex items-center gap-1 text-[11px] text-slate-500">Χονδρική
                                {lock && <span role="img" aria-label="Κλειδωμένη χονδρική" title="Κλειδωμένη χονδρική"><Lock size={12} className="text-slate-400" aria-hidden /></span>}
                            </div>
                            <div className={`text-lg font-semibold leading-tight tabular-nums ${displayPrice > 0 ? 'text-slate-900' : 'text-amber-700'}`}>
                                {displayPrice > 0 ? formatCurrency(displayPrice) : <span className="text-sm">Χωρίς τιμή</span>}
                            </div>
                        </div>
                        {displayPrice > 0 && (
                            <div className="shrink-0 text-right">
                                <div className="text-[11px] text-slate-500">Περιθώριο</div>
                                <div className={`text-sm font-semibold leading-6 tabular-nums ${margin < 30 ? 'text-red-700' : margin < 50 ? 'text-amber-700' : 'text-emerald-700'}`}>
                                    {formatDecimal(margin, 0)}%
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
});

ProductCard.displayName = 'ProductCard';

export default ProductCard;
