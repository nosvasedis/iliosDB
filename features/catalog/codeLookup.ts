import { matchCatalogVariant, matchingVariants, parseCatalogQuery, type SearchableProduct } from './catalogSearch';

export interface LookupProduct extends SearchableProduct {
  image_url?: string | null;
  created_at?: string;
}

export interface ProductMatch<T extends LookupProduct> {
  product: T;
  /** Set when what was typed already names one variant. */
  variant: NonNullable<T['variants']>[number] | null;
  /** Where the product opens: the variant named, or the first one that answers. */
  variantIndex: number;
  stock: number;
  /** Wholesale price; the cheapest one when no variant is named. */
  price: number;
  /** More than one price is hidden behind `price`. */
  from: boolean;
}

const stockOf = (item: { available_qty?: number; stock_qty?: number }) => item.available_qty ?? item.stock_qty ?? 0;

/** Price and stock for a product, for those of its variants that answer, or for the one the code names. */
export function describeProduct<T extends LookupProduct>(product: T, variant: ProductMatch<T>['variant'] = null, answering?: number[]): ProductMatch<T> {
  const all = product.variants || [];
  if (variant) return { product, variant, variantIndex: Math.max(0, all.findIndex((v) => v === variant)), stock: stockOf(variant), price: variant.selling_price || product.selling_price || 0, from: false };
  const some = !!answering && answering.length > 0 && answering.length < all.length;
  const variants = some ? answering.map((i) => all[i]) : all;
  const prices = [...new Set((variants.length ? variants.map((v) => v.selling_price || product.selling_price || 0) : [product.selling_price || 0]).filter((p) => p > 0))];
  return {
    product,
    variant: null,
    variantIndex: some ? answering[0] : 0,
    stock: (some ? 0 : stockOf(product)) + variants.reduce((total, v) => total + stockOf(v), 0),
    price: prices.length ? Math.min(...prices) : 0,
    from: prices.length > 1,
  };
}

/** Quick lookup from a home screen: exact code first, then codes that start with it, then the rest. */
export function findProducts<T extends LookupProduct>(products: readonly T[], text: string, { priceMultiplier = 1, limit = 8 } = {}): { matches: ProductMatch<T>[]; total: number } {
  const query = parseCatalogQuery(text);
  if (!query) return { matches: [], total: 0 };
  const q = text.trim().toLowerCase();
  const ranked: Array<{ rank: number; match: () => ProductMatch<T> }> = [];
  for (const product of products) {
    if (matchCatalogVariant(product, query, priceMultiplier) < 0) continue;
    const sku = product.sku.toLowerCase();
    const variants = product.variants || [];
    const exact = variants.find((v) => v.suffix && `${sku}${v.suffix.toLowerCase()}` === q);
    const answering = matchingVariants(product, query, priceMultiplier);
    const named = exact ?? (variants.length > 1 && answering.length === 1 ? variants[answering[0]] : null);
    const rank = sku === q || exact ? 0 : sku.startsWith(q) || q.startsWith(sku) ? 1 : 2;
    ranked.push({ rank, match: () => describeProduct(product, named, answering) });
  }
  ranked.sort((a, b) => a.rank - b.rank);
  const matches = ranked.slice(0, limit).map((item) => item.match());
  // One code left: answer for each of its variants, that is where the prices differ.
  const only = matches.length === 1 && !matches[0].variant ? matches[0].product : null;
  if (only && (only.variants || []).length > 1) {
    const variants = matchingVariants(only, query, priceMultiplier).map((i) => only.variants![i]);
    return { matches: variants.map((variant) => describeProduct(only, variant)), total: variants.length };
  }
  return { matches, total: ranked.length };
}

/** The latest codes that have a photograph. */
export function newestProducts<T extends LookupProduct>(products: readonly T[], limit = 6): ProductMatch<T>[] {
  return products
    .filter((product) => product.image_url && product.created_at)
    .sort((a, b) => b.created_at!.localeCompare(a.created_at!))
    .slice(0, limit)
    .map((product) => describeProduct(product));
}
