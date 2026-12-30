import { readTraitCode, stoneTrait } from '../../utils/skuTraits';
import type { Gender } from '../../types';
import { FINISH_CODES } from '../../constants';
import { normalizeProductCategory } from '../../utils/productCategories';
import { getVariantComponents } from '../../utils/pricingEngine';
import { MULTICOLOR_CODE, MULTICOLOR_NEUTRAL_NAME } from '../products/multicolorStones';

/**
 * Search of the seller and store catalogue. It reads what people type at the counter: a code in Greek
 * or Latin letters, a finish and stone code (XLR), a kind, a metal, a stone, "έως 50", "διαθέσιμα", in any order and without accents.
 */
export interface SearchableProduct {
  sku: string;
  category: string;
  gender: Gender;
  plating_type?: string;
  selling_price?: number | null;
  stock_qty?: number;
  available_qty?: number;
  variants?: readonly { suffix: string; selling_price?: number | null; stock_qty?: number; available_qty?: number }[];
}

export interface CatalogQuery {
  words: string[];
  /** Finishes and stones asked for by code: X, LR, XLR. One of each kind is enough. */
  finishes?: Set<string>;
  stones?: Set<string>;
  codes?: string[];
  min: number | null;
  max: number | null;
  inStock: boolean;
}

const LOOKALIKES: Record<string, string> = { α: 'a', β: 'b', ε: 'e', ζ: 'z', η: 'h', ι: 'i', κ: 'k', μ: 'm', ν: 'n', ο: 'o', ρ: 'p', τ: 't', υ: 'y', χ: 'x' };
/** «ΒΔΑ014» and «BDA014» are the same code to the person typing it. */
const foldCode = (text: string) => text.replace(/[αβεζηικμνορτυχ]/g, (letter) => LOOKALIKES[letter]).replace(/δ/g, 'd').replace(/σ/g, 's').replace(/λ/g, 'l').replace(/γ/g, 'g').replace(/π/g, 'p');

const FILLER = new Set(['με', 'και', 'σε', 'για', 'ευρω', '€']);
const GENDER_WORD: Record<string, string> = { Women: 'γυναικειο', Men: 'ανδρικο', Unisex: 'unisex ουδετερο' };
const PLATED: Record<string, string> = { 'Gold-Plated': 'X', 'Two-Tone': 'D', Platinum: 'H' };
/** «δακτυλίδι» and «δαχτυλίδι» are both written. */
const plain = (text: string) => normalizeProductCategory(text).replace(/δακτυλ/g, 'δαχτυλ');

/** «δαχτυλίδια», «δαχτυλίδι» → one stem. Short words stay whole. */
const stem = (word: string) => (/^[α-ω]{5,}$/.test(word) ? word.replace(/(ουσ|ων|εσ|οι|οσ|ασ|ησ|ια|[αεηιου])$/, '') : word);

const NUMBER = '(\\d+(?:[.,]\\d+)?)';
const RANGE = new RegExp(`(?:^|\\s)${NUMBER}\\s*-\\s*${NUMBER}(?:\\s*(?:€|ευρω))?(?=\\s|$)`);
const AT_MOST = new RegExp(`(?:^|\\s)(?:εωσ|μεχρι|κατω απο|<)\\s*${NUMBER}(?:\\s*(?:€|ευρω))?(?=\\s|$)`);
const AT_LEAST = new RegExp(`(?:^|\\s)(?:πανω απο|απο|>)\\s*${NUMBER}(?:\\s*(?:€|ευρω))?(?=\\s|$)`);
const toNumber = (text: string) => Number(text.replace(',', '.'));

export function parseCatalogQuery(input: string): CatalogQuery | null {
  let text = plain(input);
  if (!text) return null;
  const query: CatalogQuery = { words: [], min: null, max: null, inStock: false };
  const take = (pattern: RegExp, use: (match: RegExpMatchArray) => void) => {
    const match = text.match(pattern);
    if (!match) return;
    use(match);
    text = text.replace(pattern, ' ');
  };
  take(RANGE, (m) => { query.min = toNumber(m[1]); query.max = toNumber(m[2]); });
  // «κάτω από» holds an «από», so the upper limit is read first.
  take(AT_MOST, (m) => { query.max = toNumber(m[1]); });
  take(AT_LEAST, (m) => { query.min = toNumber(m[1]); });
  take(/(?:^|\s)χωρισ πετρ\S*/, () => query.words.push('λιτο'));
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (/^διαθεσιμ/.test(word)) query.inStock = true;
    else if (!FILLER.has(word)) {
      const code = readTraitCode(word);
      if (!code) { query.words.push(stem(word)); continue; }
      if (code.finishes.size > 0) query.finishes = new Set([...(query.finishes ?? []), ...code.finishes]);
      if (code.stones.size > 0) query.stones = new Set([...(query.stones ?? []), ...code.stones]);
      if (code.codes.length > 0) query.codes = [...(query.codes ?? []), ...code.codes];
    }
  }
  return query;
}

/** The filters that name a variant also choose which one a card shows. */
export function focusQuery(search: string, { inStock = false, finish = null, stone = null }: { inStock?: boolean; finish?: string | null; stone?: string | null } = {}): CatalogQuery | null {
  const query = parseCatalogQuery(search) ?? { words: [], min: null, max: null, inStock: false };
  const names = [finish === null ? '' : FINISH_CODES[finish] ?? '', stone ?? ''].filter(Boolean).map((name) => plain(name));
  const focused = { ...query, inStock: query.inStock || inStock, words: [...query.words, ...names] };
  return focused.words.length > 0 || focused.finishes || focused.stones || focused.inStock || focused.min !== null || focused.max !== null ? focused : null;
}

interface Entry { text: string; code: string; finish: string; stone: string; price: number; stock: number }
const entryCache = new WeakMap<object, Entry[]>();

function entriesOf(product: SearchableProduct): Entry[] {
  const known = entryCache.get(product);
  if (known) return known;
  const describe = (suffix: string, price: number | null | undefined, stock: number, description?: string | null): Entry => {
    const { finish, stone } = getVariantComponents(suffix, product.gender, description);
    // The filter names MUL by the word that covers both kinds, so the text holds that word too.
    const stoneWords = stone.code === MULTICOLOR_CODE ? `${MULTICOLOR_NEUTRAL_NAME} ${stone.name}` : stone.name || '';
    const metal = suffix ? finish.code : PLATED[product.plating_type || ''] ?? finish.code;
    const code = `${product.sku}${suffix}`;
    return {
      text: plain(`${code} ${product.category} ${FINISH_CODES[metal] ?? finish.name ?? ''} ${stone.code ? `πέτρα ${stoneWords}` : 'λιτό'} ${GENDER_WORD[product.gender] || ''}`),
      code: foldCode(normalizeProductCategory(code)),
      finish: metal,
      stone: stoneTrait(stone),
      price: price || product.selling_price || 0,
      stock,
    };
  };
  const variants = product.variants ?? [];
  const entries = variants.length > 0
    ? variants.map((v) => describe(v.suffix, v.selling_price, v.available_qty ?? v.stock_qty ?? 0, (v as { description?: string | null }).description))
    : [describe('', product.selling_price, product.available_qty ?? product.stock_qty ?? 0)];
  entryCache.set(product, entries);
  return entries;
}

const answers = (entry: Entry, query: CatalogQuery, priceMultiplier: number) => {
  const price = entry.price * priceMultiplier;
  return (!query.inStock || entry.stock > 0)
    && (query.min === null || price >= query.min)
    && (query.max === null || (price > 0 && price <= query.max))
    && (!query.finishes || query.finishes.has(entry.finish))
    && (!query.stones || query.stones.has(entry.stone))
    && (!query.codes || query.codes.some((start) => entry.code.startsWith(start.toLowerCase())))
    && query.words.every((word) => entry.text.includes(word) || entry.code.includes(foldCode(word)));
};

/** Index of the first variant that answers the query (0 for a product without variants), or -1. */
export function matchCatalogVariant(product: SearchableProduct, query: CatalogQuery | null, priceMultiplier = 1): number {
  return query ? entriesOf(product).findIndex((entry) => answers(entry, query, priceMultiplier)) : 0;
}

export function matchingVariants(product: SearchableProduct, query: CatalogQuery, priceMultiplier = 1): number[] {
  return entriesOf(product).flatMap((entry, i) => (answers(entry, query, priceMultiplier) ? [i] : []));
}
