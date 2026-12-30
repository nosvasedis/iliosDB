import { skuTraitTest } from './skuTraits';
import { wholesaleLock } from './wholesaleLocks';
import { isLegalReservedItemCode } from './legalItemCodes';
import { isSpecialCreationSku } from './specialCreationSku';
import { GlobalSettings, Material, Product } from '../types';
import { formatDecimal } from './numberFormat';
import {
  calculateProductCost,
  estimateVariantCost,
  getWholesalePriceFromProductCost,
  roundPrice,
} from './pricingEngine';

export type PricingMode = 'cost' | 'selling';
export type MarkupMode = 'adjust' | 'target' | 'formula';
export type PricingListFilter = 'locked' | 'all' | 'changes' | 'manual' | 'unchanged';
export type PricingItemStatus = 'locked' | 'will_update' | 'manual_protected' | 'unchanged';
export type PricingSortBy = 'sku' | 'diff_desc' | 'margin_asc';

export interface BulkPricingItem {
  id: string;
  sku: string;
  masterSku: string;
  variantSuffix: string | null;
  name: string;
  category: string;
  currentPrice: number;
  newPrice: number;
  lock?: ReturnType<typeof wholesaleLock>;
  candidatePrice?: number;
  suggestedPrice?: number;
  costBasis: number;
  isVariant: boolean;
  /** The code's own price, next to those of its variants. */
  isBase?: boolean;
  laborChange?: boolean;
  hasChange: boolean;
  isManualPrice: boolean;
  status: PricingItemStatus;
}

function eligible(product: Product, mode: PricingMode) {
  return (mode === 'cost' || !product.is_component) && !isLegalReservedItemCode(product.sku) && !isSpecialCreationSku(product.sku);
}

export function pricesMatch(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.01 - 1e-9;
}

export function isSellingPriceManual(
  product: Product,
  variantSuffix: string | null,
  isVariantRow: boolean,
): boolean {
  if (isVariantRow && variantSuffix !== null) {
    const variant = product.variants?.find((v) => v.suffix === variantSuffix);
    return !!variant?.selling_price_manual_override;
  }
  return !!product.selling_price_manual_override;
}

export function resolveSellingPriceManualOverride(
  newPrice: number,
  suggestedPrice: number,
  usedFormulaFill: boolean,
): boolean {
  if (usedFormulaFill) return false;
  return !pricesMatch(newPrice, suggestedPrice);
}

/** Wholesale prices. Costs are previewed by `buildCatalogueRepricing`. */
export function buildBulkPricingPreview(
  products: Product[],
  settings: GlobalSettings,
  materials: Material[],
  options: {
    markupMode: MarkupMode;
    markupPercent: number;
  },
): BulkPricingItem[] {
  const items = products.flatMap((product) => {
    if (!eligible(product, 'selling')) return [];
    const productItems: BulkPricingItem[] = [];

    const processItem = (
      variantSuffix: string | null,
      currentVal: number,
      name: string,
      isVariantRow: boolean,
    ): BulkPricingItem => {
      const costCalc =
        isVariantRow && variantSuffix !== null
          ? estimateVariantCost(product, variantSuffix, settings, materials, products)
          : calculateProductCost(product, settings, materials, products);

      const freshCost = costCalc.total;
      const suggestedPrice = getWholesalePriceFromProductCost(product, costCalc, settings);

      const isManualPrice = isSellingPriceManual(product, variantSuffix, isVariantRow);

      let newVal = 0;

      if (options.markupMode === 'adjust') {
        newVal = roundPrice(currentVal * (1 + options.markupPercent / 100), settings);
      } else if (options.markupMode === 'target') {
        const margin = options.markupPercent / 100;
        newVal = margin >= 1 ? 0 : roundPrice(freshCost / (1 - margin), settings);
      } else if (options.markupMode === 'formula') {
        newVal = suggestedPrice ?? currentVal;
      }

      const lock = wholesaleLock(product, variantSuffix);
      const candidatePrice = newVal;
      if (lock || isManualPrice) newVal = currentVal;
      const hasChange = !lock && !isManualPrice && !pricesMatch(newVal, currentVal);
      const status: PricingItemStatus = lock ? 'locked' : isManualPrice
        ? 'manual_protected'
        : hasChange
          ? 'will_update'
          : 'unchanged';

      return {
        id: variantSuffix !== null ? `${product.sku}-${variantSuffix}` : product.sku,
        sku: variantSuffix !== null ? `${product.sku}${variantSuffix}` : product.sku,
        masterSku: product.sku,
        variantSuffix,
        name,
        category: product.category,
        currentPrice: currentVal,
        newPrice: newVal,
        suggestedPrice,
        candidatePrice,
        lock,
        costBasis: freshCost,
        isVariant: isVariantRow,
        hasChange,
        isManualPrice,
        status,
      };
    };

    if (product.variants && product.variants.length > 0) {
      // The active method also refreshes the code's own price, which screens show when no variant is chosen.
      if (options.markupMode === 'formula') {
        productItems.push({ ...processItem(null, product.selling_price || 0, product.category, false), isBase: true });
      }
      product.variants.forEach((v) => {
        productItems.push(
          processItem(
            v.suffix,
            v.selling_price || 0,
            v.description || product.category,
            true,
          ),
        );
      });
    } else {
      productItems.push(
        processItem(
          null,
          product.selling_price || 0,
          product.category,
          false,
        ),
      );
    }

    return productItems;
  });

  return items.sort((a, b) => {
    if (a.hasChange !== b.hasChange) return a.hasChange ? -1 : 1;
    return a.sku.localeCompare(b.sku, undefined, { numeric: true });
  });
}

export function flattenInventoryForPricing(
  products: Product[],
  mode: PricingMode,
): BulkPricingItem[] {
  return products
    .filter(p => eligible(p, mode))
    .flatMap<BulkPricingItem>((p) => {
      const hasVariants = !!p.variants?.length;
      const variantItems = (p.variants || []).map<BulkPricingItem>((v) => ({
        id: `${p.sku}-${v.suffix}`,
        sku: `${p.sku}${v.suffix}`,
        masterSku: p.sku,
        variantSuffix: v.suffix,
        name: v.description || p.category,
        category: p.category,
        currentPrice: mode === 'cost' ? (v.active_price || 0) : (v.selling_price || 0),
        newPrice: mode === 'cost' ? (v.active_price || 0) : (v.selling_price || 0),
        suggestedPrice: undefined,
        costBasis: v.active_price || 0,
        lock: mode === 'selling' ? wholesaleLock(p, v.suffix) : null,
        isVariant: true,
        hasChange: false,
        isManualPrice: mode === 'selling' && !!v.selling_price_manual_override,
        status: 'unchanged' as PricingItemStatus,
      }));
      // Every variant has its own wholesale price; costs and labour are also kept on the code itself.
      if (hasVariants && mode === 'selling') return variantItems;

      return [
        {
          id: p.sku,
          sku: p.sku,
          masterSku: p.sku,
          variantSuffix: null,
          name: p.category,
          category: p.category,
          currentPrice: mode === 'cost' ? (p.active_price || 0) : (p.selling_price || 0),
          newPrice: mode === 'cost' ? (p.active_price || 0) : (p.selling_price || 0),
          suggestedPrice: undefined,
          costBasis: p.active_price || 0,
          lock: mode === 'selling' ? wholesaleLock(p, null) : null,
          isVariant: false,
          isBase: hasVariants,
          hasChange: false,
          isManualPrice: mode === 'selling' && !!p.selling_price_manual_override,
          status: 'unchanged' as PricingItemStatus,
        },
        ...variantItems,
      ];
    })
    .sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
}

export function countManualSellingPrices(products: Product[]): number {
  let count = 0;
  products.forEach((product) => {
    if (!eligible(product, 'selling') || product.wholesale_locked) return;
    if (product.variants && product.variants.length > 0) {
      product.variants.forEach((variant) => {
        if (!wholesaleLock(product, variant.suffix) && variant.selling_price_manual_override) count += 1;
      });
    } else if (product.selling_price_manual_override) {
      count += 1;
    }
  });
  return count;
}

export function pricingItemMatchesSearch(item: BulkPricingItem, normalizedTerm: string): boolean {
  if (!normalizedTerm) return true;
  const hasTraits = skuTraitTest(normalizedTerm);
  if (hasTraits) return hasTraits({ sku: item.masterSku, suffix: item.variantSuffix, text: `${item.name} ${item.category}` });
  const haystack = [item.sku, item.name, item.category].join(' ').toLocaleLowerCase('el');
  return haystack.includes(normalizedTerm);
}

export function filterPricingList(
  items: BulkPricingItem[],
  filter: PricingListFilter,
  searchTerm: string,
): BulkPricingItem[] {
  const normalizedTerm = searchTerm.trim().toLocaleLowerCase('el');

  return items.filter((item) => {
    if (!pricingItemMatchesSearch(item, normalizedTerm)) return false;
    if (filter === 'all') return true;
    if (filter === 'changes') return item.status === 'will_update';
    if (filter === 'locked') return !!item.lock;
    if (filter === 'manual') return item.isManualPrice && !item.lock;
    if (filter === 'unchanged') return item.status === 'unchanged';
    return true;
  });
}

/** Signed change against the stored price. Without a stored price there is nothing to compare with. */
export function formatPriceChangePercent(stored: number | null | undefined, next: number): string {
  if (!stored) return '—';
  const percent = (next / stored - 1) * 100;
  return `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${formatDecimal(Math.abs(percent), 1)}%`;
}

export function getPricingItemMargin(item: BulkPricingItem): number {
  if (item.newPrice <= 0) return 0;
  return ((item.newPrice - item.costBasis) / item.newPrice) * 100;
}

export function sortPricingList(
  items: BulkPricingItem[],
  sortBy: PricingSortBy,
): BulkPricingItem[] {
  const sorted = [...items];

  if (sortBy === 'sku') {
    sorted.sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
  } else if (sortBy === 'diff_desc') {
    sorted.sort((a, b) => {
      const diffA = Math.abs(a.newPrice - a.currentPrice);
      const diffB = Math.abs(b.newPrice - b.currentPrice);
      return diffB - diffA;
    });
  } else if (sortBy === 'margin_asc') {
    sorted.sort((a, b) => getPricingItemMargin(a) - getPricingItemMargin(b));
  }

  return sorted;
}

export function resolveManualPreview(items: BulkPricingItem[], includeManual: boolean): BulkPricingItem[] {
  if (!includeManual) return items;
  return items.map(item => {
    if (item.lock || !item.isManualPrice || item.candidatePrice == null) return item;
    const hasChange = !pricesMatch(item.candidatePrice, item.currentPrice);
    return { ...item, newPrice: item.candidatePrice, hasChange, status: hasChange ? 'will_update' : 'unchanged' };
  });
}

export function getCommitCandidates(items: BulkPricingItem[]): BulkPricingItem[] {
  return items.filter(item => !item.lock && item.status === 'will_update' && item.hasChange);
}

export function summarizePricingPreview(items: BulkPricingItem[]) {
  return {
    total: items.length,
    locked: items.filter(item => item.lock).length,
    manual: items.filter(item => item.isManualPrice && !item.lock).length,
    willUpdate: items.filter((item) => item.status === 'will_update').length,
    manualProtected: items.filter((item) => item.status === 'manual_protected').length,
    unchanged: items.filter((item) => item.status === 'unchanged').length,
  };
}
