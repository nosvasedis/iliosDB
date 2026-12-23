import { normalizeGreekForSearch } from '../../utils/greekSearch';

/** Lower case, no accents, one sigma. */
export const foldSearch = (text: string): string => normalizeGreekForSearch(text).replace(/ς/g, 'σ').trim();

/** The Greek keyboard: what each Latin key would have typed. */
const GREEK_KEYS: Record<string, string> = {
  a: 'α', b: 'β', c: 'ψ', d: 'δ', e: 'ε', f: 'φ', g: 'γ', h: 'η', i: 'ι', j: 'ξ', k: 'κ', l: 'λ', m: 'μ',
  n: 'ν', o: 'ο', p: 'π', r: 'ρ', s: 'σ', t: 'τ', u: 'θ', v: 'ω', w: 'σ', x: 'χ', y: 'υ', z: 'ζ',
};
const LATIN_KEYS: Record<string, string> = Object.fromEntries(
  Object.entries(GREEK_KEYS).filter(([latin]) => latin !== 'w').map(([latin, greek]) => [greek, latin]),
);

const retype = (text: string, keys: Record<string, string>) => Array.from(text, (char) => keys[char] ?? char).join('');

/** The query as typed, and as it would read had the other keyboard language been on. */
export function searchVariants(query: string): string[] {
  const typed = foldSearch(query);
  if (!typed) return [];
  return [...new Set([typed, retype(typed, GREEK_KEYS), retype(typed, LATIN_KEYS)])];
}

/** 4 = same, 3 = starts with, 2 = a word starts with, 1 = contains, 0 = no match. */
export function scoreText(text: string | null | undefined, variants: readonly string[]): number {
  const target = foldSearch(text ?? '');
  if (!target) return 0;
  let best = 0;
  for (const query of variants) {
    if (target === query) return 4;
    if (target.startsWith(query)) best = Math.max(best, 3);
    else {
      const words = query.split(/\s+/);
      const targetWords = target.split(/[\s&\-./]+/);
      if (words.every((word) => targetWords.some((candidate) => candidate.startsWith(word)))) best = Math.max(best, 2);
      else if (words.every((word) => target.includes(word))) best = Math.max(best, 1);
    }
  }
  return best;
}
