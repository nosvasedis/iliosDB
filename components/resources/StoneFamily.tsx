import React from 'react';
import type { Material } from '../../types';
import { getStoneFamily, STONE_FAMILIES, type StoneFamily } from '../../features/resources/stoneFamilies';
import { FilterChip } from '../ui/kit';

export function StoneFamilyBadge({ material }: { material: Pick<Material, 'type' | 'name' | 'stones_per_strand'> }) {
  const family = STONE_FAMILIES.find((entry) => entry.id === getStoneFamily(material));
  if (!family) return null;
  return <span title={family.label} className={`inline-flex max-w-full rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-tight ring-1 ring-inset ${family.tone}`}>{family.label}</span>;
}

export function StoneFamilyFilters({ value, onChange, materials }: { value: StoneFamily | 'all'; onChange: (value: StoneFamily | 'all') => void; materials: readonly Material[] }) {
  const families = STONE_FAMILIES.filter((family) => family.id !== 'strand');
  return <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ομάδα συμβατικών πετρών">
    {[{ id: 'all' as const, shortLabel: 'Όλες οι ομάδες', label: '' }, ...families].map((family) => {
      const count = materials.filter((material) => {
        const group = getStoneFamily(material);
        return family.id === 'all' ? group !== null && group !== 'strand' : group === family.id;
      }).length;
      return <FilterChip key={family.id} active={value === family.id} onClick={() => onChange(family.id)} count={count} className="max-sm:h-10">{family.shortLabel}</FilterChip>;
    })}
  </div>;
}

export function StoneFamilyHint({ material }: { material: Pick<Material, 'type' | 'name' | 'stones_per_strand'> }) {
  return <div className="space-y-1.5 rounded-xl bg-slate-50 p-3">
    <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-slate-600">Ομάδα πέτρας</span><StoneFamilyBadge material={material} /></div>
    <p className="text-xs leading-relaxed text-slate-500">Αυτόματη ταξινόμηση: Πέρλες / Μαργαριτάρια έχουν δική τους ομάδα, ονόματα με «ζιργκόν» → Ζιργκόν, Κορδόνι Αιματίτης / Όνυχας → πέτρες για κολιέ, υπόλοιπες συμβατικές → Διπλέτες. Οι πέτρες σε σειρά παραμένουν στο Κορδόνι. Οι ειδικές τιμές και ο αποθηκευμένος τύπος υλικού διατηρούνται ανά κωδικό.</p>
  </div>;
}
