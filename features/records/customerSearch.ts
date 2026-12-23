/**
 * Έξυπνη αναζήτηση για Παρακαταθήκες και Επισκευές: αγνοεί τόνους και τελικό
 * σίγμα, δέχεται λέξεις με οποιαδήποτε σειρά, greeklish («papad» → ΠΑΠΑΔΟΠΟΥΛΟΣ)
 * και αριθμούς (τηλέφωνο, ΑΦΜ, κωδικό πελάτη).
 */

const COMBINING_MARKS = /\p{M}/gu;

function foldChar(char: string): string {
  const base = char.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase();
  return base === 'ς' ? 'σ' : base;
}

export function foldText(value: string | null | undefined): string {
  return Array.from(value || '').map(foldChar).join('');
}

const GREEK_DIGRAPHS: Array<[RegExp, string]> = [
  [/ου/g, 'u'], [/ει/g, 'i'], [/οι/g, 'i'], [/αι/g, 'e'], [/μπ/g, 'b'], [/ντ/g, 'd'], [/γκ/g, 'g'], [/γγ/g, 'g'],
];

const GREEK_TO_LATIN: Record<string, string> = {
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm',
  ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', τ: 't', υ: 'i', φ: 'f', χ: 'x', ψ: 'ps', ω: 'o',
};

/** Τρόποι που γράφεται ο ίδιος ήχος με λατινικά, ώστε να συμπίπτουν. */
const LATIN_VARIANTS: Array<[RegExp, string]> = [
  [/ou/g, 'u'], [/ei/g, 'i'], [/oi/g, 'i'], [/ai/g, 'e'], [/mp/g, 'b'], [/nt/g, 'd'], [/gk/g, 'g'], [/gg/g, 'g'],
  [/ph/g, 'f'], [/ch/g, 'x'], [/ks/g, 'x'], [/kh/g, 'x'], [/h/g, 'i'], [/y/g, 'i'], [/w/g, 'o'], [/b/g, 'v'],
  [/([a-z])\1+/g, '$1'],
];

/** Κοινή λατινική «φωνητική» μορφή ελληνικού ή greeklish κειμένου. */
export function phoneticText(value: string | null | undefined): string {
  let text = foldText(value);
  for (const [pattern, replacement] of GREEK_DIGRAPHS) text = text.replace(pattern, replacement);
  text = Array.from(text).map((char) => GREEK_TO_LATIN[char] ?? char).join('');
  // Το «th» (θ) προστατεύεται ώστε το «h» να μη γίνει «i».
  text = text.replace(/th/g, '8');
  for (const [pattern, replacement] of LATIN_VARIANTS) text = text.replace(pattern, replacement);
  return text;
}

export function queryTokens(query: string): string[] {
  return foldText(query).split(/\s+/).filter(Boolean);
}

const HAS_LATIN = /[a-z]/;

/** Κάθε λέξη της αναζήτησης πρέπει να βρίσκεται κάπου στα πεδία. */
export function matchesSearch(parts: Array<string | null | undefined>, query: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  const haystack = foldText(parts.filter(Boolean).join(' '));
  let phonetic: string | null = null;
  return tokens.every((token) => {
    if (haystack.includes(token)) return true;
    if (!HAS_LATIN.test(token)) return false;
    phonetic ??= phoneticText(haystack);
    return phonetic.includes(phoneticText(token));
  });
}

export interface HighlightSegment {
  text: string;
  hit: boolean;
}

/** Χωρίζει το κείμενο σε τμήματα, σημειώνοντας όσα ταιριάζουν στην αναζήτηση. */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const tokens = queryTokens(query);
  const chars = Array.from(text || '');
  if (tokens.length === 0 || chars.length === 0) return [{ text: text || '', hit: false }];
  // Θέση κάθε «διπλωμένου» χαρακτήρα στον αρχικό πίνακα.
  const origin: number[] = [];
  let folded = '';
  chars.forEach((char, index) => {
    for (const unit of foldChar(char).split('')) {
      folded += unit;
      origin.push(index);
    }
  });
  const hit = new Array<boolean>(chars.length).fill(false);
  for (const token of tokens) {
    for (let from = folded.indexOf(token); from >= 0; from = folded.indexOf(token, from + token.length)) {
      for (let position = from; position < from + token.length; position += 1) hit[origin[position]] = true;
    }
  }
  const segments: HighlightSegment[] = [];
  chars.forEach((char, index) => {
    const last = segments[segments.length - 1];
    if (last && last.hit === hit[index]) last.text += char;
    else segments.push({ text: char, hit: hit[index] });
  });
  return segments;
}

// ──────────────────────────────────────────────
//  Πελάτες
// ──────────────────────────────────────────────

export interface CustomerSearchSource {
  id: string;
  full_name: string;
  phone?: string | null;
  mobile_phone?: string | null;
  landline_phone?: string | null;
  vat_number?: string | null;
  customer_code?: string | null;
  address?: string | null;
  profession?: string | null;
}

export interface CustomerIndexEntry<T extends CustomerSearchSource = CustomerSearchSource> {
  customer: T;
  name: string;
  words: string[];
  phoneticWords: string[];
  digits: string[];
  extra: string;
}

const onlyDigits = (value: string | null | undefined) => (value || '').replace(/\D/g, '');

export function buildCustomerIndex<T extends CustomerSearchSource>(customers: T[]): Array<CustomerIndexEntry<T>> {
  return customers.map((customer) => {
    const name = foldText(customer.full_name);
    const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return {
      customer,
      name,
      words,
      phoneticWords: words.map((word) => phoneticText(word)),
      digits: [customer.mobile_phone, customer.landline_phone, customer.phone, customer.vat_number, customer.customer_code]
        .flatMap((value) => (value || '').split(/[/,;]/))
        .map(onlyDigits)
        .filter(Boolean),
      extra: foldText([customer.address, customer.profession, customer.customer_code].filter(Boolean).join(' ')),
    };
  });
}

function scoreToken(entry: CustomerIndexEntry, token: string): number {
  if (entry.words.some((word) => word.startsWith(token))) return 100;
  if (entry.name.includes(token)) return 60;
  if (/^\d+$/.test(token)) {
    if (foldText(entry.customer.customer_code) === token) return 120;
    if (token.length >= 3 && entry.digits.some((value) => value.includes(token))) return 70;
  }
  if (HAS_LATIN.test(token)) {
    const phonetic = phoneticText(token);
    if (entry.phoneticWords.some((word) => word.startsWith(phonetic))) return 80;
    if (entry.phoneticWords.join(' ').includes(phonetic)) return 40;
  }
  if (entry.extra.includes(token)) return 25;
  return 0;
}

/**
 * Ταξινομημένα αποτελέσματα. Το `weight` ανεβάζει πελάτες με πρόσφατη ή
 * ανοιχτή δραστηριότητα όταν το ταίριασμα είναι ισοδύναμο.
 */
export function searchCustomers<T extends CustomerSearchSource>(
  index: Array<CustomerIndexEntry<T>>,
  query: string,
  limit = 12,
  weight: (customer: T) => number = () => 0,
): T[] {
  const tokens = queryTokens(query);
  const scored: Array<{ entry: CustomerIndexEntry<T>; score: number }> = [];
  for (const entry of index) {
    let score = 0;
    let matched = true;
    for (const token of tokens) {
      const value = scoreToken(entry, token);
      if (value === 0) { matched = false; break; }
      score += value;
    }
    if (!matched) continue;
    if (tokens.length > 0 && entry.name.startsWith(tokens[0])) score += 20;
    scored.push({ entry, score: score + Math.min(15, weight(entry.customer)) });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name, 'el'))
    .slice(0, limit)
    .map((item) => item.entry.customer);
}

// ──────────────────────────────────────────────
//  Σχετικές ημερομηνίες
// ──────────────────────────────────────────────

/** Ημέρες από σήμερα (αρνητικό = πέρασε), με βάση το τοπικό ημερολόγιο. */
export function calendarDaysUntil(value: string | null | undefined, now: Date = new Date()): number | null {
  if (!value) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value.slice(0, 10)) ? value.slice(0, 10) : null;
  if (!dateOnly) return null;
  const [year, month, day] = dateOnly.split('-').map(Number);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.UTC(year, month - 1, day) - today) / 86_400_000);
}

export function describeDaysUntil(days: number | null): string {
  if (days === null) return '—';
  if (days === 0) return 'σήμερα';
  if (days === 1) return 'αύριο';
  if (days === -1) return 'χθες';
  return days > 0 ? `σε ${days} ημέρες` : `πριν ${-days} ημέρες`;
}
