import { FINISH_CODES, STONE_CODES_MEN, STONE_CODES_WOMEN } from '../constants';
import type { Gender } from '../types';
import { MULTICOLOR_CODE, MULTICOLOR_NAMES, MULTICOLOR_NEUTRAL_NAME } from '../features/products/multicolorStones';
import { normalizeGreekForSearch } from './greekSearch';
import { getVariantComponents, type VariantDescriptionSource } from './pricingEngine';

/**
 * Reads what a search says about the piece itself, not its code: `X` is everything gold-plated,
 * `XLR` everything gold-plated with labradorite, `LR` labradorite in any finish, `DA XLR` or `DAXLR` the
 * same inside one family. Greek words («επίχρυσο λαμπραδορίτης») and a keyboard left on Greek («ΧΛΡ») work too.
 *
 * It answers null for plain codes and free text, so every screen keeps its own search for those.
 */
export interface SkuTraitQuery {
  finishes: ReadonlySet<string>;
  /** Stone names, because one name can have different codes for men and women. Empty = any stone or none. */
  stones: ReadonlySet<string>;
  noStone: boolean;
  /** Code beginnings; one of them must fit. */
  codes: readonly string[];
  /** Loose numbers; all of them must be in the code. */
  digits: readonly string[];
  /** What is left (a category, a gender…); all of it must be in the item's text. */
  words: readonly string[];
  /** What was understood, in words: «Επίχρυσο · Λαμπραδορίτης». */
  label: string;
}

export interface SkuTraitItem {
  sku: string;
  suffix?: string | null;
  gender?: Gender;
  /** Names the kind of a multicolour stone and the finish of a product that has no variants. */
  product?: (Exclude<VariantDescriptionSource, string | null> & { gender?: Gender; category?: string; plating_type?: string }) | null;
  /** More text the loose words may be found in. */
  text?: string | null;
}

/** Families whose letters would otherwise read as a finish or a stone, or be glued to one (`DAXLR`). */
const FAMILIES = ['XR', 'RN', 'MN', 'PN', 'KL', 'SK', 'DA', 'RZ', 'ST', 'BR', 'KN', 'DM', 'STX', 'CR', 'BDA', 'BST', 'KD', 'SP'];
const FAMILIES_LONGEST_FIRST = [...FAMILIES].sort((a, b) => b.length - a.length);
const GREEK_KEYS: Record<string, string> = { α: 'A', β: 'B', ψ: 'C', δ: 'D', ε: 'E', φ: 'F', γ: 'G', η: 'H', ι: 'I', ξ: 'J', κ: 'K', λ: 'L', μ: 'M', ν: 'N', ο: 'O', π: 'P', ρ: 'R', σ: 'S', τ: 'T', θ: 'U', ω: 'V', χ: 'X', υ: 'Y', ζ: 'Z' };
/** «Ρ» looks like P, although the key types R. */
const LOOKALIKES: Record<string, string> = { ...GREEK_KEYS, ρ: 'P' };
const PLATED: Record<string, string> = { 'Gold-Plated': 'X', 'Two-Tone': 'D', Platinum: 'H' };
const FINISH_WORDS: [RegExp, string][] = [
  [/^(επι)?χρυσ(ο|α|οσ|η|ων|ου|ουσ|εσ)?$/, 'X'], [/^πατιν/, 'P'], [/^διχρωμ/, 'D'], [/^(επι)?πλατιν/, 'H'], [/^λουστρ/, ''],
];
const FILLER = new Set(['με', 'και', 'σε', 'για', 'πετρα', 'πετρεσ', 'ολα', 'η', 'σκετο', 'σκετα']);

const fold = (text: string) => normalizeGreekForSearch(text).replace(/ς/g, 'σ').trim();
const stem = (word: string) => (/^[α-ω]{5,}$/.test(word) ? word.replace(/(ουσ|ων|εσ|οι|οσ|ασ|ησ|ια|ου|[αεηιου])$/, '') : word);
const retype = (text: string, keys: Record<string, string>) => Array.from(text, (char) => keys[char] ?? char).join('').toUpperCase();

/** The code that was meant when the keyboard was left on Greek: «ΣΚ005» is SK005. */
export function latinSkuKeys(text: string): string {
  return retype(fold(text), GREEK_KEYS);
}

const NAMES_BY_CODE = new Map<string, string[]>();
for (const table of [STONE_CODES_WOMEN, STONE_CODES_MEN]) {
  for (const [code, name] of Object.entries(table)) {
    const names = code === MULTICOLOR_CODE ? [MULTICOLOR_NEUTRAL_NAME, ...Object.values(MULTICOLOR_NAMES)] : [name];
    NAMES_BY_CODE.set(code, [...new Set([...(NAMES_BY_CODE.get(code) ?? []), ...names])]);
  }
}
const STONE_NAMES = [...new Set([...NAMES_BY_CODE.values()].flat())]
  .map((name) => ({ name, stems: fold(name).split(/[\s+-]+/).filter(Boolean).map(stem) }));

interface Reading { finish?: string; stones?: string[]; family?: string }

/** The letters as a variant suffix: finish, stone, or both. `partial` lets the stone be half typed. */
function readSuffix(letters: string, partial: boolean): Reading | null {
  const finish = letters[0] && letters[0] in FINISH_CODES ? letters[0] : undefined;
  const rest = letters.slice(1);
  if (finish && !rest) return { finish };
  const afterFinish = finish ? NAMES_BY_CODE.get(rest) ?? (rest.endsWith('S') ? NAMES_BY_CODE.get(rest.slice(0, -1)) : undefined) : undefined;
  if (afterFinish) return { finish, stones: afterFinish };
  const alone = NAMES_BY_CODE.get(letters);
  if (alone) return { stones: alone };
  if (!partial || !finish) return null;
  const begun = [...NAMES_BY_CODE].filter(([code]) => code.startsWith(rest)).flatMap(([, names]) => names);
  return begun.length > 0 ? { finish, stones: begun } : null;
}

function readLetters(letters: string): Reading | null {
  if (letters.length > 9 || !/^[A-Z]+$/.test(letters) || FAMILIES.includes(letters)) return null;
  const exact = readSuffix(letters, false);
  if (exact) return exact;
  for (const family of FAMILIES_LONGEST_FIRST) {
    if (!letters.startsWith(family)) continue;
    const reading = readSuffix(letters.slice(family.length), false);
    if (reading) return { ...reading, family };
  }
  return letters.length <= 4 ? readSuffix(letters, true) : null;
}

/** A code token in Latin, or in Greek letters because of the keyboard. */
function readToken(token: string): Reading | null {
  if (/^[a-z]+$/.test(token)) return readLetters(token.toUpperCase());
  if (!/^[α-ω]{1,5}$/.test(token)) return null;
  const typed = retype(token, GREEK_KEYS);
  if (FAMILIES.includes(typed)) return null;
  const exact = readSuffix(typed, false) ?? readSuffix(retype(token, LOOKALIKES), false);
  return exact ?? null;
}

/** «Μαρία» must not turn into the beginning of «Μαργαριτάρι», so a stem shorter than four letters counts for nothing. */
function stoneStem(token: string): string | null {
  const known = (word: string) => STONE_NAMES.some(({ stems }) => stems.some((part) => part.startsWith(word)));
  const short = stem(token);
  if (short.length >= 4 && known(short)) return short;
  return token.length >= 3 && known(token) ? token : null;
}

/** The names every word fits; a name that is said in full beats the longer ones that contain it. */
function stonesNamed(words: string[]): string[] {
  const fits = STONE_NAMES.filter(({ stems }) => words.every((word) => stems.some((part) => part.startsWith(word))));
  const whole = fits.filter(({ stems }) => stems.length === words.length && stems.every((part) => words.includes(part)));
  if (whole.length > 0) return whole.map(({ name }) => name);
  if (fits.length > 0 || words.length < 2) return fits.map(({ name }) => name);
  return [...new Set(words.flatMap((word) => stonesNamed([word])))];
}

function listNames(names: readonly string[], typed: string): string {
  if (names.length <= 3) return names.join(' ή ');
  return `${typed} (${names.length} πέτρες)`;
}

function build(query: string): SkuTraitQuery | null {
  const finishes = new Set<string>();
  const stones = new Set<string>();
  const codes: string[] = [];
  const digits: string[] = [];
  const words: string[] = [];
  const stoneWords: string[] = [];
  const typedStones: string[] = [];
  let noStone = false;

  let text = fold(query).replace(/[·,;]+/g, ' ');
  text = text.replace(/(^|\s)χωρισ πετρ\S*(?=\s|$)/g, () => { noStone = true; return ' '; });
  for (const token of text.split(/\s+/).filter(Boolean)) {
    if (FILLER.has(token)) continue;
    const finish = FINISH_WORDS.find(([pattern]) => pattern.test(token));
    if (finish) { finishes.add(finish[1]); continue; }
    const reading = readToken(token);
    if (reading) {
      if (reading.finish !== undefined) finishes.add(reading.finish);
      reading.stones?.forEach((name) => stones.add(name));
      if (reading.stones) typedStones.push(token.toUpperCase());
      if (reading.family) codes.push(reading.family);
      continue;
    }
    const latin = /^[α-ω]{2,3}$/.test(token) ? retype(token, GREEK_KEYS) : token.toUpperCase();
    if (/^\d+$/.test(token)) digits.push(token);
    else if (FAMILIES.includes(latin) || /\d/.test(token)) codes.push(...new Set([latin, token.toUpperCase()]));
    else {
      const stone = stoneStem(token);
      if (stone) { stoneWords.push(stone); typedStones.push(`«${token}»`); }
      else words.push(stem(token));
    }
  }
  if (stoneWords.length > 0) stonesNamed(stoneWords).forEach((name) => stones.add(name));
  if (finishes.size === 0 && stones.size === 0 && !noStone) return null;

  const label = [
    [...finishes].map((code) => FINISH_CODES[code]).join(' ή '),
    listNames([...stones], typedStones.join(' ')),
    noStone ? 'Χωρίς πέτρα' : '',
    [...codes.filter((code) => /^[A-Z0-9-]+$/.test(code)), ...digits].join(' '),
    words.join(' '),
  ].filter(Boolean).join(' · ');
  return { finishes, stones, noStone, codes, digits, words, label };
}

/** Only the letters of a code (`X`, `XLR`, «ΧΛΡ»), for a search that reads names and everything else by itself. */
export function readTraitCode(token: string): Pick<SkuTraitQuery, 'finishes' | 'stones' | 'codes'> | null {
  const reading = readToken(fold(token));
  return reading && {
    finishes: new Set(reading.finish === undefined ? [] : [reading.finish]),
    stones: new Set(reading.stones),
    codes: reading.family ? [reading.family] : [],
  };
}

const CACHE = new Map<string, SkuTraitQuery | null>();

export function parseSkuTraits(query: string | null | undefined): SkuTraitQuery | null {
  const text = (query ?? '').trim();
  if (!text) return null;
  const known = CACHE.get(text);
  if (known !== undefined) return known;
  if (CACHE.size > 200) CACHE.clear();
  const result = build(text);
  CACHE.set(text, result);
  return result;
}

const TRAITS = new Map<string, { finish: string; stone: string; stoneCode: string }>();

/** The stone's name, or ''. A woman's ring with a men's stone code (XKR) still holds that stone. */
export function stoneTrait({ code, name }: { code: string; name?: string | null }): string {
  if (!code) return '';
  return (name && name !== code ? name : NAMES_BY_CODE.get(code)?.[0]) || code;
}

/** Finish and stone of one sellable piece. A product without variants takes the finish of its plating. */
export function skuTraitsOf({ suffix, gender, product }: Omit<SkuTraitItem, 'sku'>): { finish: string; stone: string; stoneCode: string } {
  const clean = (suffix ?? '').trim().toUpperCase();
  const who = product?.gender ?? gender;
  if (!clean) return { finish: PLATED[(!product?.variants?.length && product?.plating_type) || ''] ?? '', stone: '', stoneCode: '' };
  const described = clean.endsWith(MULTICOLOR_CODE) ? product : undefined;
  const key = `${clean}|${who ?? ''}`;
  const known = described ? undefined : TRAITS.get(key);
  if (known) return known;
  const { finish, stone } = getVariantComponents(clean, who, described);
  const traits = { finish: finish.code, stone: stoneTrait(stone), stoneCode: stone.code };
  if (!described) TRAITS.set(key, traits);
  return traits;
}

export function matchesSkuTraits(query: SkuTraitQuery, item: SkuTraitItem): boolean {
  const { finish, stone } = skuTraitsOf(item);
  if (query.finishes.size > 0 && !query.finishes.has(finish)) return false;
  if (query.noStone && stone) return false;
  if (query.stones.size > 0 && !query.stones.has(stone)) return false;
  if (query.codes.length > 0 || query.digits.length > 0) {
    const code = `${item.sku}${item.suffix ?? ''}`.toUpperCase();
    if (query.codes.length > 0 && !query.codes.some((start) => code.startsWith(start))) return false;
    if (!query.digits.every((part) => code.includes(part))) return false;
  }
  if (query.words.length === 0) return true;
  const text = fold(`${item.sku} ${item.product?.category ?? ''} ${item.text ?? ''}`);
  return query.words.every((word) => text.includes(word));
}

/**
 * For a list of pieces: a test when the search names a finish or stone, otherwise null.
 * `names`: the box also searches people, so short Greek letters («ΛΑ», the start of a name) stay a name.
 */
export function skuTraitTest(query: string | null | undefined, { names = false } = {}): ((item: SkuTraitItem) => boolean) | null {
  if (names && fold(query ?? '').split(/\s+/).some((word) => /^[α-ω]{2,5}$/.test(word))) return null;
  const traits = parseSkuTraits(query);
  return traits && ((item) => matchesSkuTraits(traits, item));
}

type TraitProduct = NonNullable<SkuTraitItem['product']> & { sku: string; description?: string | null };

/** The variants of a product that answer the search. A product without variants counts as one, with suffix ''. */
export function matchingTraitSuffixes(query: SkuTraitQuery, product: TraitProduct): string[] {
  const suffixes = product.variants?.length ? product.variants.map((variant) => variant.suffix) : [''];
  return suffixes.filter((suffix) => matchesSkuTraits(query, { sku: product.sku, suffix, product, text: product.description }));
}

/** The same for a list of products: one variant that fits is enough. */
export function productTraitTest(query: string | null | undefined): ((product: TraitProduct) => boolean) | null {
  const traits = parseSkuTraits(query);
  return traits && ((product) => matchingTraitSuffixes(traits, product).length > 0);
}

/** Another thing the same letters can mean. `query` is the search that says exactly that. */
export function skuTraitAlternatives(query: string): { label: string; query: string }[] {
  const letters = query.trim().toUpperCase();
  if (!/^[A-Z]{2,4}$/.test(letters)) return [];
  const names = NAMES_BY_CODE.get(letters) ?? [];
  const current = parseSkuTraits(letters);
  // PCO is copper on patina, and also green copper on its own; LE is one stone for men and another for women.
  const readAsStone = current !== null && current.finishes.size === 0;
  if (letters === MULTICOLOR_CODE || (readAsStone && names.length < 2)) return [];
  return names.map((name) => ({ label: name, query: name }));
}
