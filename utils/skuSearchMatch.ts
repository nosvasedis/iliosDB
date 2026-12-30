import type { Gender } from '../types';
import { matchesSkuTraits, parseSkuTraits, type SkuTraitItem } from './skuTraits';

/**
 * Shared smart SKU prefix matching used by order search and finance analytics.
 *
 * Rules:
 * 1. Master-only query → any suffix variant qualifies.
 * 2. Query extending into suffix → filter to matching variants.
 * 3. Prefix-based so DA001D matches DA001DLE, DA001DPR, etc.
 * 4. A query that names a finish or a stone (X, XLR, LR, DA XLR) → every code with it; see skuTraits.
 */

/** Two letters start a code search; one is enough when it names a finish. */
export const isSkuQueryReady = (query: string): boolean => normalizeSkuQuery(query).length >= 2 || parseSkuTraits(query) !== null;

export function normalizeSkuQuery(query: string): string {
  return query.toUpperCase().replace(/\s+/g, '');
}

export function buildFullSku(masterSku: string, variantSuffix?: string | null): string {
  const suffix = (variantSuffix ?? '').trim();
  return normalizeSkuQuery(masterSku + suffix);
}

/**
 * Determines whether a master SKU + suffix matches the typed query.
 */
export function skuPartsMatchQuery(
  masterSku: string,
  variantSuffix: string | null | undefined,
  query: string,
  about: Pick<SkuTraitItem, 'gender' | 'product' | 'text'> = {},
): boolean {
  if (!query) return false;
  const traits = parseSkuTraits(query);
  if (traits) return matchesSkuTraits(traits, { ...about, sku: masterSku, suffix: variantSuffix });
  const q = normalizeSkuQuery(query);
  if (q.length < 2) return false;

  const fullSku = buildFullSku(masterSku, variantSuffix);
  const master = normalizeSkuQuery(masterSku);

  if (fullSku.startsWith(q)) return true;
  if (q === master) return true;

  return false;
}

export interface SkuMatchableItem {
  sku: string;
  variant_suffix?: string | null;
}

export function itemMatchesSkuQuery(item: SkuMatchableItem, query: string, product?: SkuTraitItem['product']): boolean {
  return skuPartsMatchQuery(item.sku, item.variant_suffix, query, { product });
}

export interface SkuMatchableEvent {
  sku: string;
  variantSuffix?: string | null;
  itemNote?: string | null;
  gender?: Gender;
  category?: string;
}

export function financeEventMatchesSkuQuery(event: SkuMatchableEvent, query: string, product?: SkuTraitItem['product']): boolean {
  if (skuPartsMatchQuery(event.sku, event.variantSuffix, query, { gender: event.gender, product, text: event.category })) return true;
  if (parseSkuTraits(query)) return false;
  const normalizedQuery = query.trim().toLocaleLowerCase('el-GR');
  return normalizedQuery.length >= 2 && (event.itemNote || '').toLocaleLowerCase('el-GR').includes(normalizedQuery);
}
