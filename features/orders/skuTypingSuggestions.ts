import type { Product, ProductVariant } from '../../types';
import { resolveScannedVariant } from '../../utils/pricingEngine';
import { resolveSkuSizeInput } from '../../utils/skuSizeInput';
import { latinSkuKeys, matchingTraitSuffixes, parseSkuTraits } from '../../utils/skuTraits';
import { getSizingInfo, type ProductSizingInfo } from '../../utils/sizing';

export interface SkuTypingRow {
  key: string;
  product: Product;
  /** The piece itself, ready for the order. Undefined for a product that has no variants. */
  variant?: ProductVariant;
  /** A product with several variants that still has to be narrowed down. */
  choices: number;
  /** Exactly what is typed; the first row, and what Enter takes. */
  exact: boolean;
}

export interface SkuTyping {
  rows: SkuTypingRow[];
  /** What Enter takes: the exact code, or the only suggestion left. */
  enter: SkuTypingRow | null;
  size?: string;
  /** Digits after the dash that are not a size of this piece (yet). */
  sizeToken?: string;
  /** Sizes that still fit what is typed; only once the piece itself is known. */
  sizes: string[];
  sizing: ProductSizingInfo | null;
  /** The code without a size, to put a chosen size after. */
  code: string;
}

const MAX_ROWS = 24;
/** Up to this many products are opened into their variants right away. */
const OPEN_UP_TO = 2;

const natural = (a: string, b: string) => a.localeCompare(b, 'el', { numeric: true });
const suffixesOf = (product: Product) => product.variants || [];

function productRow(product: Product, exact = false): SkuTypingRow {
  const variant = resolveScannedVariant(product, undefined);
  return variant === null
    ? { key: product.sku, product, choices: suffixesOf(product).length, exact }
    : variantRow(product, variant, exact);
}

function variantRow(product: Product, variant: ProductVariant | undefined, exact = false): SkuTypingRow {
  return { key: `${product.sku}|${variant?.suffix ?? ''}`, product, variant, choices: 0, exact };
}

function findRows(sellable: Product[], code: string): SkuTypingRow[] {
  const isInside = (product: Product) => code.length > product.sku.length && code.startsWith(product.sku)
    && suffixesOf(product).some((variant) => `${product.sku}${variant.suffix}`.startsWith(code));
  const begins = sellable
    .filter((product) => product.sku.startsWith(code) || isInside(product))
    .sort((a, b) => natural(a.sku, b.sku));
  const rows = begins.flatMap((product) => {
    const open = begins.length <= OPEN_UP_TO || code.startsWith(product.sku);
    if (!open || suffixesOf(product).length < 2) return [productRow(product)];
    return suffixesOf(product)
      .filter((variant) => `${product.sku}${variant.suffix}`.startsWith(code))
      .sort((a, b) => natural(a.suffix, b.suffix))
      .map((variant) => variantRow(product, variant));
  });
  if (code.length < 3) return rows;
  const within = sellable.filter((product) => product.sku.includes(code) && !begins.includes(product)).sort((a, b) => natural(a.sku, b.sku));
  return [...rows, ...within.map((product) => productRow(product))];
}

/** «XLR», «λαμπραδορίτης»: the pieces themselves when a product has only one that fits. */
function findByTraits(sellable: Product[], text: string): SkuTypingRow[] {
  const traits = parseSkuTraits(text);
  if (!traits) return [];
  return sellable.flatMap((product) => {
    const fitting = matchingTraitSuffixes(traits, product);
    if (fitting.length === 0) return [];
    const variants = suffixesOf(product);
    const only = fitting.length === 1 ? variants.find((variant) => variant.suffix === fitting[0]) : undefined;
    return [only ? variantRow(product, only) : productRow(product)];
  }).sort((a, b) => natural(a.product.sku, b.product.sku));
}

/** Everything the code field shows while an order is being typed. Best row first. */
export function buildSkuTyping(input: string, products: Product[]): SkuTyping {
  const typed = input.trim().toUpperCase();
  const sellable = products.filter((product) => !product.is_component);
  const read = (text: string): SkuTyping => {
    const sized = resolveSkuSizeInput(text, sellable, true);
    const code = (sized.sizeToken ? sized.sku : text).replace(/[\s-]+$/, '');
    // «RN001P-» already names the piece; only the number is missing.
    const match = sized.match ?? (code === text ? null : resolveSkuSizeInput(code, sellable).match);
    let exact: SkuTypingRow | null = null;
    if (match) {
      const variant = resolveScannedVariant(match.product, match.variant);
      exact = variant === null ? productRow(match.product, true) : variantRow(match.product, variant, true);
    }
    const found = code.length < 2 ? [] : findRows(sellable, code);
    const others = exact ? found.filter((row) => row.key !== exact.key) : found;
    // Once a size is being typed the piece is settled, so nothing else is offered.
    const settled = exact && code !== text;
    // A main code that still needs a choice is shown as its variants, not as one more row.
    const rows = settled || !exact ? (exact ? [exact] : others) : exact.choices > 0 ? others : [exact, ...others];
    const sizing = exact ? getSizingInfo(exact.product) : null;
    const token = sized.sizeToken;
    return {
      rows: rows.slice(0, MAX_ROWS),
      enter: exact ?? (rows.length === 1 ? rows[0] : null),
      size: sized.size,
      sizeToken: token,
      sizing,
      sizes: sizing && !sized.size && exact?.choices === 0 ? sizing.sizes.filter((size) => !token || size.startsWith(token)) : [],
      code,
    };
  };

  const first = read(typed);
  if (first.rows.length > 0 || typed.length < 2) return first;
  const latin = latinSkuKeys(typed);
  if (latin !== typed) {
    const retyped = read(latin);
    if (retyped.rows.length > 0) return retyped;
  }
  const rows = findByTraits(sellable, typed).slice(0, MAX_ROWS);
  return { ...first, rows, enter: rows.length === 1 ? rows[0] : null };
}
