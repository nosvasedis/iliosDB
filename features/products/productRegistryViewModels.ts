import { productTraitTest } from '../../utils/skuTraits';
import { MULTICOLOR_CODE, multicolorKindFromText } from './multicolorStones';
import { isStoneWithExtra } from './stoneGroups';
import { Material, MaterialType, PlatingType, Product, ProductVariant, Gender, Collection } from '../../types';
import { getProductTheme, getReligiousCollectionIds, type ProductTheme } from './productThemes';
import { getComponentFamily, type ComponentFamily } from '../resources/componentFamilies';
import { isVisibleProductCatalogRow } from './catalogVisibility';
import {
  calculateProductCost,
  estimateVariantCost,
  getSuggestedWholesalePriceForProduct,
  getVariantComponents,
} from '../../utils/pricingEngine';
import { resolveInvoiceTotalWeight, type InvoiceTotalWeightResult } from '../../utils/invoiceTotalWeight';
import { getProductCategoryOptions, matchesProductCategory } from '../../utils/productCategories';
import { matchesProductCollection } from '../../utils/productCollectionScopes';

export interface RegistrySearchableProduct {
  product: Product;
  skuUpper: string;
  categoryLower: string;
  platingTypes: Set<string>;
  variantStoneCodes: Array<{ code: string; name: string }>;
  variantStoneCodeSet: Set<string>;
  collectionIds: Set<number>;
  hasStoneInRecipe: boolean;
  theme: ProductTheme;
  componentFamily: ComponentFamily | null;
}

export type RegistrySortMode =
  | 'sku_asc'
  | 'sku_desc'
  | 'created_desc'
  | 'created_asc'
  | 'category_asc'
  | 'price_desc'
  | 'price_asc';

export const REGISTRY_SORT_OPTIONS: Array<{ id: RegistrySortMode; label: string; helper: string }> = [
  { id: 'sku_asc', label: 'Κωδικός', helper: 'Α→Ω' },
  { id: 'sku_desc', label: 'Κωδικός', helper: 'Ω→Α' },
  { id: 'created_desc', label: 'Νεότερα', helper: 'Πρώτα' },
  { id: 'created_asc', label: 'Παλαιότερα', helper: 'Πρώτα' },
  { id: 'category_asc', label: 'Κατηγορία', helper: 'Α→Ω' },
  { id: 'price_desc', label: 'Τιμή', helper: 'Υψηλ→Χαμηλ' },
  { id: 'price_asc', label: 'Τιμή', helper: 'Χαμηλ→Υψηλ' },
];

export interface ProductRegistryFilters {
  category: string;
  gender: 'All' | Gender;
  searchTerm: string;
  stone: string;
  plating: string;
  productionType: string;
  collection: string;
  sortBy: RegistrySortMode;
  theme?: string;
  componentFamily?: string;
}

export interface ProductRegistryTableVariant {
  masterSku: string;
  variantSku: string;
  product: Product;
  variant: ProductVariant | null;
  label: string;
  image: string | null;
  price: number;
  cost: number;
  costBreakdown: any;
  suggestedPrice: number;
  weight: number;
  invoiceWeight: InvoiceTotalWeightResult;
}

export function buildSearchableProducts(
  products: Product[],
  stoneMaterialIds: Set<string>,
  collections: readonly Collection[] = [],
): RegistrySearchableProduct[] {
  const religiousIds = getReligiousCollectionIds(collections);
  return products.filter(isVisibleProductCatalogRow).map((product) => {
    const platingTypes = new Set<string>();
    const { finish: masterFinish } = getVariantComponents(product.sku, product.gender);

    if (product.plating_type === PlatingType.GoldPlated) platingTypes.add('X');
    if (product.plating_type === PlatingType.Platinum) platingTypes.add('H');
    if (product.plating_type === PlatingType.None) platingTypes.add(masterFinish.code || '');

    const variantStoneCodes: Array<{ code: string; name: string }> = [];
    (product.variants || []).forEach((variant) => {
      const { finish, stone } = getVariantComponents(variant.suffix, product.gender, variant.description);
      platingTypes.add(finish.code);
      if (stone.code && stone.name) {
        // MUL is two different things, so each gets its own filter (MUL:doublet, MUL:zircon).
        const kind = stone.code === MULTICOLOR_CODE ? multicolorKindFromText(variant.description) : null;
        variantStoneCodes.push({ code: kind ? `${stone.code}:${kind}` : stone.code, name: stone.name });
      }
    });

    return {
      product,
      theme: getProductTheme(product, religiousIds),
      componentFamily: getComponentFamily(product),
      skuUpper: product.sku.toUpperCase(),
      categoryLower: product.category.toLowerCase(),
      platingTypes,
      variantStoneCodes,
      variantStoneCodeSet: new Set(variantStoneCodes.map(({ code }) => code)),
      collectionIds: new Set(product.collections || []),
      hasStoneInRecipe: product.recipe.some((item) => item.type === 'raw' && stoneMaterialIds.has(item.id)),
    };
  });
}

export function getGroupedProductCategories(products: Product[]) {
  const parents = new Set<string>();
  const children = new Map<string, Set<string>>();
  getProductCategoryOptions(products.filter(isVisibleProductCatalogRow).map((product) => product.category)).forEach(({ value, root, depth }) => {
    parents.add(root);
    if (depth > 0) {
      if (!children.has(root)) children.set(root, new Set());
      children.get(root)!.add(value);
    }
  });

  return { parents: Array.from(parents).sort(), children };
}

export function getAvailableRegistryStones(
  searchableProducts: RegistrySearchableProduct[],
  gender: 'All' | Gender,
) {
  const stoneMap = new Map<string, { id: string; name: string; count: number }>();
  searchableProducts.forEach(({ product, variantStoneCodes }) => {
    if (gender !== 'All' && product.gender !== gender) return;
    variantStoneCodes.forEach(({ code, name }) => {
      if (stoneMap.has(code)) stoneMap.get(code)!.count++;
      else stoneMap.set(code, { id: code, name, count: 1 });
    });
  });

  return Array.from(stoneMap.values()).sort((a, b) => {
    // One basic stone and something extra: listed after the plain stones.
    const extraCompare = Number(isStoneWithExtra(a.name)) - Number(isStoneWithExtra(b.name));
    if (extraCompare !== 0) return extraCompare;
    const nameCompare = a.name.localeCompare(b.name, 'el', { sensitivity: 'base' });
    return nameCompare !== 0 ? nameCompare : a.id.localeCompare(b.id, 'el', { sensitivity: 'base' });
  });
}

function compareRegistrySku(a: Product, b: Product): number {
  return a.sku.localeCompare(b.sku, undefined, { numeric: true, sensitivity: 'base' });
}

/** Effective wholesale price for one variant (same rule as registry table rows). */
export function getVariantSellingPrice(product: Product, variant: ProductVariant): number {
  return variant.selling_price || product.selling_price || 0;
}

/** Mean selling price across all variants; master price when the SKU has no variants. */
export function getProductAverageSellingPrice(product: Product): number {
  const variants = product.variants || [];
  if (variants.length === 0) {
    return product.selling_price || 0;
  }
  const total = variants.reduce(
    (sum, variant) => sum + getVariantSellingPrice(product, variant),
    0,
  );
  return total / variants.length;
}

export function getProductCreatedAtMs(product: Product): number {
  if (!product.created_at) return 0;
  const ms = new Date(product.created_at).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function filterRegistryProducts(
  searchableProducts: RegistrySearchableProduct[],
  filters: ProductRegistryFilters,
) {
  const normalizedSearchTerm = filters.searchTerm.trim().toLowerCase();
  const hasTraits = productTraitTest(filters.searchTerm);
  const normalizedSearchSku = filters.searchTerm.trim().toUpperCase();

  const filtered = searchableProducts.filter(({ product, skuUpper, categoryLower, platingTypes, variantStoneCodeSet, hasStoneInRecipe, theme, componentFamily }) => {
    if (filters.theme && filters.theme !== 'all' && theme !== filters.theme) return false;
    if (filters.componentFamily && filters.componentFamily !== 'all' && componentFamily !== filters.componentFamily) return false;
    const matchesGender = filters.gender === 'All' || product.gender === filters.gender;
    const matchesSearch = !normalizedSearchTerm || (hasTraits ? hasTraits(product) : skuUpper.includes(normalizedSearchSku) || categoryLower.includes(normalizedSearchTerm));
    const matchesCategory = matchesProductCategory(product.category, filters.category);
    if (!matchesGender || !matchesSearch || !matchesCategory) return false;

    if (filters.stone === 'with') {
      if (!hasStoneInRecipe) return false;
    } else if (filters.stone === 'without') {
      if (hasStoneInRecipe) return false;
    } else if (filters.stone !== 'all' && !variantStoneCodeSet.has(filters.stone)) {
      return false;
    }

    if (filters.plating !== 'all') {
      if (filters.plating === 'lustre' && (!platingTypes.has('') || ['P', 'D', 'X', 'H'].some((code) => platingTypes.has(code)))) return false;
      if (filters.plating === 'patina' && !platingTypes.has('P')) return false;
      if (filters.plating === 'gold' && !platingTypes.has('X')) return false;
      if (filters.plating === 'platinum' && !platingTypes.has('H')) return false;
    }

    if (filters.productionType !== 'all') {
      if (filters.productionType === 'InHouse' && product.production_type !== 'InHouse') return false;
      if (filters.productionType === 'Imported' && product.production_type !== 'Imported') return false;
    }

    if (!matchesProductCollection(product, filters.collection)) return false;

    return true;
  }).map(({ product }) => product);

  return filtered.sort((a, b) => {
    switch (filters.sortBy) {
      case 'sku_desc':
        return compareRegistrySku(b, a);
      case 'created_desc':
        return getProductCreatedAtMs(b) - getProductCreatedAtMs(a);
      case 'created_asc':
        return getProductCreatedAtMs(a) - getProductCreatedAtMs(b);
      case 'category_asc': {
        const categoryCompare = a.category.localeCompare(b.category, undefined, { sensitivity: 'base' });
        return categoryCompare !== 0 ? categoryCompare : compareRegistrySku(a, b);
      }
      case 'price_desc': {
        const priceDiff = getProductAverageSellingPrice(b) - getProductAverageSellingPrice(a);
        return priceDiff !== 0 ? priceDiff : compareRegistrySku(a, b);
      }
      case 'price_asc': {
        const priceDiff = getProductAverageSellingPrice(a) - getProductAverageSellingPrice(b);
        return priceDiff !== 0 ? priceDiff : compareRegistrySku(a, b);
      }
      case 'sku_asc':
      default:
        return compareRegistrySku(a, b);
    }
  });
}

export function buildPrintableSkuMap(products?: Product[]) {
  const map = new Map<string, { product: Product; variant?: ProductVariant }>();
  products?.forEach((product) => {
    map.set(product.sku, { product });
    product.variants?.forEach((variant) => {
      map.set(`${product.sku}${variant.suffix}`, { product, variant });
    });
  });
  return map;
}

export function buildRegistryTableVariants(
  rows: Array<{
    masterSku: string;
    variantSku: string;
    product: Product;
    variant: ProductVariant | null;
    label: string;
    image: string | null;
  }>,
  settings: any,
  materials: Material[],
  products: Product[],
  productsMap?: Map<string, Product>,
  materialsMap?: Map<string, Material>,
): ProductRegistryTableVariant[] {
  return rows.map((row) => {
    const invoiceWeight = resolveInvoiceTotalWeight(row.product, products, materials);
    if (row.variant) {
      const estCost = estimateVariantCost(row.product, row.variant.suffix, settings, materials, products, undefined, productsMap, materialsMap);
      const suggestedPrice = getSuggestedWholesalePriceForProduct(row.product, row.variant.suffix, settings, materials, products, productsMap, materialsMap);
      const weight = estCost.breakdown.details?.total_weight || (row.product.weight_g + (row.product.secondary_weight_g || 0));

      return {
        ...row,
        price: row.variant.selling_price || row.product.selling_price,
        cost: estCost.total,
        costBreakdown: estCost.breakdown,
        suggestedPrice,
        weight,
        invoiceWeight,
      };
    }

    const costCalc = calculateProductCost(row.product, settings, materials, products, 0, new Set(), undefined, productsMap, materialsMap);
    const suggestedPrice = getSuggestedWholesalePriceForProduct(row.product, null, settings, materials, products, productsMap, materialsMap);
    const weight = costCalc.breakdown.details?.total_weight || (row.product.weight_g + (row.product.secondary_weight_g || 0));

    return {
      ...row,
      price: row.product.selling_price,
      cost: costCalc.total,
      costBreakdown: costCalc.breakdown,
      suggestedPrice,
      weight,
      invoiceWeight,
    };
  });
}
