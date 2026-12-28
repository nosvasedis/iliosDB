import type { Product } from '../../types';
import { getVariantComponents, type VariantDescriptionSource } from '../../utils/pricingEngine';
import {
  searchSkuProductOptions,
  selectionFromOption,
  type SkuCatalogScope,
  type SkuPickerOption,
} from '../../utils/skuProductPicker';
import { matchSkuSize, splitSkuSizeInput } from '../../utils/skuSizeInput';
import { getSizingInfo } from '../../utils/sizing';
import { normalizeInventorySizeInfo } from '../inventory/posting';
import { parseStockEntryInput } from '../inventory/stockEntry';
import type { InventoryAvailability } from '../inventory/types';

/** Ένα τεμάχιο όπως το διάλεξε ο χρήστης από την έξυπνη αναζήτηση. */
export interface PickedPiece {
  sku: string;
  variantSuffix: string;
  sizeInfo: string;
  /** null όταν δεν γράφτηκε ποσότητα. */
  quantity: number | null;
  product: Product | null;
}

export interface PieceQuery {
  /** Το κομμάτι που αναζητείται στον κατάλογο. */
  term: string;
  sizeToken?: string;
  quantity: number | null;
}

const QUANTITY_SUFFIX = /(?:\s+[X×]|\s*\*)\s*(\d{1,3})$/;

/**
 * Χωρίζει κείμενο όπως «DA100X 52 x3» σε κωδικό, μέγεθος και ποσότητα. Όταν
 * η πρώτη λέξη δεν περιέχει αριθμό, ολόκληρο το κείμενο θεωρείται περιγραφή.
 */
export function splitPieceQuery(text: string): PieceQuery {
  let rest = text.trim().toUpperCase();
  let quantity: number | null = null;
  const suffix = rest.match(QUANTITY_SUFFIX);
  if (suffix && suffix.index! > 0) {
    quantity = Number(suffix[1]) || null;
    rest = rest.slice(0, suffix.index).trim();
  }
  const [first = '', ...others] = rest.split(/\s+/);
  if (!/\d/.test(first)) return { term: rest, quantity };
  const parts = splitSkuSizeInput(others.length === 1 ? `${first} ${others[0]}` : first);
  return { term: parts.sku, sizeToken: parts.sizeToken, quantity };
}

export interface PieceSuggestionGroup {
  sku: string;
  product: Product | null;
  options: SkuPickerOption[];
}

/** Προτάσεις ομαδοποιημένες ανά μητρώο, με τη σειρά που τις κατέταξε η αναζήτηση. */
export function suggestPieces(
  products: Product[],
  term: string,
  scope: SkuCatalogScope = 'products',
  maxGroups = 6,
  maxVariants = 12,
): PieceSuggestionGroup[] {
  if (!term.trim()) return [];
  const groups = new Map<string, PieceSuggestionGroup>();
  for (const option of searchSkuProductOptions(products, term, 80, { scope })) {
    let group = groups.get(option.sku);
    if (!group) {
      if (groups.size >= maxGroups) continue;
      group = { sku: option.sku, product: option.product || null, options: [] };
      groups.set(option.sku, group);
    }
    if (group.options.length < maxVariants) group.options.push(option);
  }
  return [...groups.values()];
}

/**
 * Το κομμάτι που διάλεξε ο χρήστης από τις προτάσεις, με όσα έγραψε δίπλα. Όπως
 * και στο Enter: αριθμός που δεν είναι μέγεθος του προϊόντος είναι ποσότητα.
 */
export function pieceFromOption(option: SkuPickerOption, query: PieceQuery): PickedPiece {
  const selection = selectionFromOption(option);
  const token = query.sizeToken;
  const size = token && option.product ? matchSkuSize(token, getSizingInfo(option.product)) : undefined;
  const loneNumber = !size && token && /^\d+$/.test(token) ? Number(token) || null : null;
  return {
    sku: selection.sku,
    variantSuffix: selection.variant_suffix || '',
    sizeInfo: size ? normalizeInventorySizeInfo(size) : '',
    quantity: query.quantity ?? loneNumber,
    product: option.product || null,
  };
}

export type PieceResolution =
  | { piece: PickedPiece; reason?: undefined }
  | { piece?: undefined; reason: 'empty' | 'not-found' | 'needs-variant' | 'bad-quantity' };

/** Τι σημαίνει το κείμενο όταν ο χρήστης (ή ο σαρωτής) πατήσει Enter. */
export function resolvePieceText(
  text: string,
  products: Product[],
  scope: SkuCatalogScope = 'products',
): PieceResolution {
  const query = splitPieceQuery(text);
  if (!query.term) return { reason: 'empty' };
  const catalog = scope === 'all' ? products : products.filter((product) => (scope === 'components') === Boolean(product.is_component));
  const normalized = query.quantity === null ? text : `${text.trim().replace(/(?:\s+[xX×]|\s*\*)\s*\d{1,3}$/, '')} x${query.quantity}`;
  const result = parseStockEntryInput(normalized, catalog);
  if ('entry' in result) {
    const { entry } = result;
    return {
      piece: {
        sku: entry.product.sku,
        variantSuffix: entry.variantSuffix,
        sizeInfo: entry.sizeInfo,
        quantity: entry.quantity,
        product: entry.product,
      },
    };
  }
  return { reason: result.reason };
}

export interface VariantDescription {
  finishCode: string;
  finishName: string;
  stoneCode: string;
  stoneName: string;
  /** «Επίχρυσο · Λάπις» */
  label: string;
}

export function describeVariant(suffix: string | null | undefined, gender?: Product['gender'], described?: VariantDescriptionSource): VariantDescription {
  const { finish, stone } = getVariantComponents(suffix || '', gender, described);
  return {
    finishCode: finish.code,
    finishName: finish.name,
    stoneCode: stone.code,
    stoneName: stone.name,
    label: [finish.name, stone.name].filter(Boolean).join(' · '),
  };
}

export const stockKey = (sku: string, variantSuffix?: string | null): string => `${sku}|${variantSuffix || ''}`;

/** Ελεύθερα τεμάχια ανά κωδικό και παραλλαγή (όλα τα μεγέθη). */
export function buildStockMap(availability: InventoryAvailability[] | undefined, warehouseId?: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of availability || []) {
    if (warehouseId && row.warehouseId !== warehouseId) continue;
    const free = Math.max(0, row.onHand - row.reserved);
    if (free === 0) continue;
    const key = stockKey(row.productSku, row.variantSuffix);
    map.set(key, (map.get(key) || 0) + free);
  }
  return map;
}
