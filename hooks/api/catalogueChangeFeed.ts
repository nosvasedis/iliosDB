import type { LiveChange } from './hiddenTabQueue';

/** One row per change of products or variants, however many codes it touched. Written by the database. */
export const CATALOGUE_FEED_TABLE = 'catalogue_changes';

const COVERED_BY_FEED = new Set(['products', 'product_variants']);
/** Thousands of rows per price copy; `price_snapshots` announces the copy itself. */
const NOT_LIVE = new Set(['price_snapshot_items']);

/** The tables a channel really listens to, for the tables its screens depend on. */
export function liveTablesFor(tables: readonly string[]): string[] {
  const live = tables.filter((table) => !COVERED_BY_FEED.has(table) && !NOT_LIVE.has(table));
  return tables.some((table) => COVERED_BY_FEED.has(table)) ? [CATALOGUE_FEED_TABLE, ...live] : live;
}

/** The same changes as if each product had been announced. Without a list, one change that names no code refreshes everything. */
export function expandCatalogueChange(payload: LiveChange): LiveChange[] {
  if (payload.table !== CATALOGUE_FEED_TABLE) return [payload];
  const skus = payload.new?.skus;
  if (!Array.isArray(skus) || skus.length === 0) return [{ table: 'products', eventType: 'UPDATE' }];
  return skus.map((sku) => ({ table: 'products', eventType: 'UPDATE', new: { sku } }));
}
