import type { StoneCatalogEntry } from './variantSmartAdd';
import { MULTICOLOR_CODE } from './multicolorStones';

/** One basic stone plus something extra («Κόπερ + Μαργαριτάρι»). Not the same thing as a multicolour piece. */
export const isStoneWithExtra = (name: string): boolean => name.includes('+');

/** Stone families derived from catalogue names, so new codes fall into a group automatically. The first match wins. */
export const STONE_GROUPS: ReadonlyArray<{ id: string; label: string; match: (stone: Pick<StoneCatalogEntry, 'code' | 'name'>) => boolean }> = [
  { id: 'extra', label: 'Πέτρα + κάτι ακόμη', match: (s) => isStoneWithExtra(s.name) },
  { id: 'multicolor', label: 'Πολύχρωμα', match: (s) => s.code === MULTICOLOR_CODE },
  { id: 'zircon', label: 'Ζιργκόν', match: (s) => s.name.includes('Ζιργκόν') },
  { id: 'copper', label: 'Κόπερ', match: (s) => s.name.includes('Κόπερ') },
  { id: 'agate', label: 'Αχάτες', match: (s) => s.name.includes('Αχάτης') },
  { id: 'triplet', label: 'Τριπλέτες', match: (s) => s.name.includes('Τριπλέτα') },
  { id: 'suleman', label: 'Σουλεμάνηδες', match: (s) => s.name.includes('Σουλεμάνης') },
  { id: 'natural', label: 'Ημιπολύτιμοι', match: () => true },
];

/** The order in which the groups are offered: plain stones first, the special ones last. */
export const STONE_GROUP_ORDER = ['zircon', 'copper', 'agate', 'triplet', 'suleman', 'natural', 'multicolor', 'extra'];

export const getStoneGroupId = (stone: Pick<StoneCatalogEntry, 'code' | 'name'>): string => STONE_GROUPS.find((group) => group.match(stone))!.id;

/** Registry filters: plain stones, then multicolour, then «stone + extra», leaving out what is empty. */
export function splitRegistryStones<T extends { id: string; name: string }>(stones: T[]): { label: string | null; stones: T[] }[] {
  const isMulticolor = (stone: T) => stone.id.split(':')[0] === MULTICOLOR_CODE;
  return [
    { label: null, stones: stones.filter((stone) => !isMulticolor(stone) && !isStoneWithExtra(stone.name)) },
    { label: 'Πολύχρωμα', stones: stones.filter(isMulticolor) },
    { label: 'Πέτρα + κάτι ακόμη', stones: stones.filter((stone) => isStoneWithExtra(stone.name)) },
  ].filter((group) => group.stones.length > 0);
}
