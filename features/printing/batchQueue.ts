import type { Product, ProductVariant } from '../../types';
import { FINISH_CODES } from '../../constants';
import { expandSkuRange, getVariantSuffixDisplayCodes, transliterateForBarcode } from '../../utils/pricingEngine';
import { getSizingInfo } from '../../utils/sizing';
import { matchSkuSize, splitSkuSizeInput } from '../../utils/skuSizeInput';
import { parseBatchLabelInputLine } from './batchLabelInput';
import { buildBatchLabelOverrideKey } from './batchLabelOverrides';

export interface BatchCodeMatch {
  product: Product;
  variant?: ProductVariant;
}

export interface BatchQueueItem extends BatchCodeMatch {
  quantity: number;
  size?: string;
}

export interface BatchQueueEntry extends BatchQueueItem {
  kind: 'item';
  key: string;
}

export interface BatchQueueMissing {
  kind: 'missing';
  key: string;
  token: string;
  /** Text that keeps this unresolved code in the queue when other lines change. */
  line: string;
}

export type BatchQueueLine = BatchQueueEntry | BatchQueueMissing;

/** Finish letters in the order the workshop reads them; '' is Λουστρέ. */
const FINISH_ORDER = ['P', 'X', 'D', 'H', ''];
/** DA755 is the plain ring and DA755S (or BR001MS) the same design with stones, saved as its own SKU. */
const STONE_EDITION_TAILS = ['S', 'MS'];

const suffixOf = (variant?: ProductVariant) => (variant?.suffix || '').trim().toUpperCase();

export const batchCode = ({ product, variant }: BatchCodeMatch) => product.sku.toUpperCase() + suffixOf(variant);

export const batchItemCode = (item: BatchCodeMatch & { size?: string }) =>
  batchCode(item) + (item.size ? `-${item.size}` : '');

/** Which finish a variant has, and which stone, as the rest of the app displays them. */
export function batchVariantCodes({ product, variant }: BatchCodeMatch) {
  const suffix = suffixOf(variant);
  const codes = getVariantSuffixDisplayCodes(suffix, product.gender, product);
  // PCO reads as Λουστρέ + Πράσινο Κόπερ or Πατίνα + Κόπερ; the saved description settles it.
  if (!codes.finishCode && suffix && FINISH_CODES[suffix[0]] && variant?.description?.trim().startsWith(FINISH_CODES[suffix[0]])) {
    return { finishCode: suffix[0], stoneCode: suffix.slice(1) };
  }
  return codes;
}

export interface BatchCodeIndex {
  codes: Map<string, BatchCodeMatch>;
  masters: Map<string, Product>;
}

/** One pass over the catalogue, so a queue of hundreds of codes does not rescan it for every line. */
export function buildBatchCodeIndex(products: Product[]): BatchCodeIndex {
  const codes = new Map<string, BatchCodeMatch>();
  const masters = new Map<string, Product>();
  const add = <T,>(map: Map<string, T>, code: string, value: T) => {
    for (const key of [code, transliterateForBarcode(code).toUpperCase()]) {
      if (!map.has(key)) map.set(key, value);
    }
  };
  for (const product of products) {
    const sku = product.sku.toUpperCase();
    add(masters, sku, product);
    add(codes, sku, { product, variant: product.variants?.find(variant => !suffixOf(variant)) });
    for (const variant of product.variants || []) {
      if (suffixOf(variant)) add(codes, sku + suffixOf(variant), { product, variant });
    }
  }
  // Reserved for special creations; never a catalogue product.
  codes.delete('SP');
  masters.delete('SP');
  return { codes, masters };
}

/** The longest SKU the text starts with, and what was typed after it. */
export function findBatchMaster(code: string, index: BatchCodeIndex): { product: Product; tail: string } | null {
  for (let length = code.length; length > 1; length--) {
    const product = index.masters.get(code.slice(0, length));
    if (product) return { product, tail: code.slice(length) };
  }
  return null;
}

/** The product itself plus its stone editions, when those are saved as separate SKUs. */
function designFamily(product: Product, index: BatchCodeIndex): Product[] {
  const hasStone = (owner: Product) => (variant: ProductVariant) => Boolean(batchVariantCodes({ product: owner, variant }).stoneCode);
  if (!/\d$/.test(product.sku) || product.variants?.some(hasStone(product))) return [product];
  const editions = STONE_EDITION_TAILS
    .map(tail => index.masters.get(product.sku.toUpperCase() + tail))
    .filter((edition): edition is Product => Boolean(edition?.variants?.length && edition.variants.every(hasStone(edition))));
  return [product, ...editions];
}

export interface BatchFinishGroup {
  finish: string;
  name: string;
  matches: BatchCodeMatch[];
}

/** Every variant of a design, stone editions included, split by metal finish. */
export function getBatchFinishGroups(product: Product, index: BatchCodeIndex): BatchFinishGroup[] {
  const all: BatchCodeMatch[] = designFamily(product, index)
    .flatMap(owner => (owner.variants || []).map(variant => ({ product: owner, variant })));
  return FINISH_ORDER
    .map(finish => ({
      finish,
      name: FINISH_CODES[finish],
      matches: all.filter(match => batchVariantCodes(match).finishCode === finish),
    }))
    .filter(group => group.matches.length > 0);
}

/**
 * What one code stands for.
 * - `RN036P`: every patina variant of RN036. `DA755D`: DA755D and every D variant of DA755S.
 * - `RN036PKR`: that variant only.
 * - `RN036`: its Λουστρέ variant if it has one, otherwise all its variants.
 * With `exactFirst` a complete code always means only itself. Saved queue lines and scans use that.
 */
export function resolveBatchCode(code: string, index: BatchCodeIndex, exactFirst = false): BatchCodeMatch[] {
  const exact = index.codes.get(code);
  if (exact && (exact.variant || !exact.product.variants?.length)) {
    if (exactFirst || suffixOf(exact.variant).length !== 1) return [exact];
  } else if (exact) {
    return (exact.product.variants || []).map(variant => ({ product: exact.product, variant }));
  }

  const master = findBatchMaster(code, index);
  if (master && master.tail && FINISH_ORDER.includes(master.tail)) {
    const group = getBatchFinishGroups(master.product, index).find(item => item.finish === master.tail);
    if (group) return group.matches;
  }
  return exact ? [exact] : [];
}

/** Resolves what is typed in the entry field: a code, a code with size, or a range. */
export function resolveBatchEntry(input: string, index: BatchCodeIndex): Array<{ matches: BatchCodeMatch[]; size?: string; token: string }> {
  return expandSkuRange(input.trim().toUpperCase()).map(token => {
    const { sku, sizeToken } = splitSkuSizeInput(token);
    const matches = resolveBatchCode(sku, index);
    const size = matches.length ? matchSkuSize(sizeToken, getSizingInfo(matches[0].product)) : undefined;
    return { token, size, matches: sizeToken && !size ? [] : matches };
  });
}

export function parseBatchQueue(text: string, index: BatchCodeIndex): BatchQueueLine[] {
  const lines: BatchQueueLine[] = [];
  const seen = new Map<string, number>();

  text.split(/\r?\n/).forEach((line, lineIndex) => {
    const unsized = parseBatchLabelInputLine(line);
    if (!unsized) return;
    const tokens = expandSkuRange(unsized.rawToken);

    tokens.forEach((token, tokenIndex) => {
      const { sku, sizeToken } = splitSkuSizeInput(token);
      const matches = resolveBatchCode(sku, index, true);
      const parsed = matches.length
        ? parseBatchLabelInputLine(line, getSizingInfo(matches[0].product))
        : null;

      if (!parsed || (sizeToken && !parsed.size)) {
        lines.push({
          kind: 'missing',
          key: `missing|${lineIndex}|${tokenIndex}`,
          token,
          line: tokens.length === 1 ? line.trim() : `${token} ${unsized.quantity}`,
        });
        return;
      }

      for (const match of matches) {
        const code = batchItemCode({ ...match, size: parsed.size });
        const occurrence = seen.get(code) || 0;
        seen.set(code, occurrence + 1);
        lines.push({
          kind: 'item',
          key: buildBatchLabelOverrideKey({ sku: batchCode(match), size: parsed.size, occurrence }),
          ...match,
          quantity: parsed.quantity,
          size: parsed.size,
        });
      }
    });
  });
  return lines;
}

export const serializeBatchQueue = (lines: ReadonlyArray<BatchQueueLine | BatchQueueItem>) =>
  lines.map(line => 'line' in line ? line.line : `${batchItemCode(line)} ${line.quantity}`).join('\n');

/**
 * Adds labels to a queue: the same code and size gets a larger quantity, a new variant goes next to
 * the other variants of its product, and a new product goes last (or first with `newestFirst`).
 */
export function addToBatchQueue<T extends BatchQueueItem | BatchQueueLine>(
  queue: ReadonlyArray<T>,
  added: ReadonlyArray<BatchQueueItem>,
  newestFirst = false,
): Array<T | BatchQueueItem> {
  const next: Array<T | BatchQueueItem> = [...queue];
  const fresh: BatchQueueItem[] = [];
  for (const item of added) {
    const code = batchItemCode(item);
    const same = next.findIndex(line => 'product' in line && batchItemCode(line) === code);
    if (same >= 0) {
      const line = next[same] as T & BatchQueueItem;
      next[same] = { ...line, quantity: line.quantity + item.quantity };
      continue;
    }
    const last = next.map(line => 'product' in line ? line.product.sku : '').lastIndexOf(item.product.sku);
    if (last >= 0) next.splice(last + 1, 0, item);
    else {
      const queued = fresh.find(line => batchItemCode(line) === code);
      if (queued) queued.quantity += item.quantity;
      else fresh.push({ ...item });
    }
  }
  return newestFirst ? [...fresh, ...next] : [...next, ...fresh];
}
